/**
 * HiAnime ("Zoro") Engine
 * Extracts streams (sub and dub) from HiAnime endpoints.
 */

import * as cheerio from 'cheerio';
import { fetchHtml, fetchJson } from '../utils/http.js';
import { normalizeTitle, isUnwantedTeaser, titlesMatch } from '../utils/string.js';

const HIANIME_BASE = 'https://hianime.de.com';

export const ENGINE_INFO = {
  id: 'hianime',
  name: 'HiAnime (Zoro)',
  lang: 'en',
  audio: 'sub',
  description: 'English subbed and dubbed anime episodes via HiAnime/Megacloud.',
};

/**
 * Searches HiAnime for matching series.
 * @param {string} query
 * @returns {Promise<Array<{ title: string, slug: string }>>}
 */
export async function searchAnime(query) {
  if (!query) return [];
  try {
    const html = await fetchHtml(`${HIANIME_BASE}/filter?keyword=${encodeURIComponent(query)}`, {
      headers: { Referer: `${HIANIME_BASE}/` },
      timeoutMs: 8000,
    });

    const $ = cheerio.load(html);
    const candidates = [];

    $('.flw-item').each((_, el) => {
      // Use .first() to prevent concatenating .film-name and .d-title
      const title = $(el).find('.film-name').first().text().trim() || $(el).find('.d-title').first().text().trim();
      const href = $(el).find('a.film-poster-ahref').attr('href') || '';
      const m = href.match(/\/(?:watch|anime)\/([a-z0-9-]+?)(?:\/ep-|\?|$)/i);
      if (m && title) {
        candidates.push({ title, slug: m[1] });
      }
    });

    return candidates;
  } catch {
    return [];
  }
}

/**
 * Resolves streams for a given anime title and episode number.
 * @param {{ title: string, episode: number, audio?: 'sub' | 'dub', romaji?: string }} params
 * @returns {Promise<Array<any>>}
 */
export async function resolveStreams({ title, episode = 1, audio = 'sub', romaji = '' }) {
  const searchQueries = [title, romaji].filter(Boolean);
  if (!searchQueries.length) return [];

  for (const q of searchQueries) {
    try {
      const candidates = await searchAnime(q);
      if (!candidates.length) continue;

      const normQ = normalizeTitle(q);

      // Filter out unwanted concept movies, teasers, and specials unless requested
      const pool = candidates.filter((c) => !isUnwantedTeaser(c.title, q));

      const exact =
        candidates.find((c) => c.title.toLowerCase() === q.toLowerCase()) ||
        candidates.find((c) => normalizeTitle(c.title) === normQ) ||
        pool.find((c) => titlesMatch(c.title, q));

      if (!exact?.slug) continue;

      const watchUrl = `${HIANIME_BASE}/watch/${exact.slug}`;
      const pageHtml = await fetchHtml(watchUrl, { timeoutMs: 8000 });
      const $page = cheerio.load(pageHtml);
      const animeId =
        $page('.layout-page[data-id]').attr('data-id') ||
        $page('#sync-data[data-id]').attr('data-id') ||
        $page('[data-id]').attr('data-id');

      if (!animeId) continue;

      const epListData = await fetchJson(`${HIANIME_BASE}/ajax/episode/list/${animeId}`, {
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          Referer: watchUrl,
        },
        timeoutMs: 8000,
      });

      const epHtml = epListData?.html || epListData?.result || '';
      const $ep = cheerio.load(epHtml);

      let targetDataIds = null;
      $ep('.ep-item').each((idx, el) => {
        if (targetDataIds) return;
        const epHref = $ep(el).attr('href') || '';
        const numMatch = epHref.match(/ep-(\d+)/) || [$ep(el).text().trim(), String(idx + 1)];
        const epNum = parseInt(numMatch[1], 10);
        if (epNum === Number(episode)) {
          targetDataIds = $ep(el).attr('data-ids');
        }
      });

      if (!targetDataIds) continue;

      const serverData = await fetchJson(
        `${HIANIME_BASE}/ajax/server/list?servers=${encodeURIComponent(targetDataIds)}`,
        {
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
            Referer: watchUrl,
          },
          timeoutMs: 8000,
        }
      );

      // If server list failed or series is unreleased
      if (!serverData || serverData.status === 500) {
        continue;
      }

      const srvHtml = serverData?.html || serverData?.result || '';
      const $srv = cheerio.load(srvHtml);
      const servers = [];

      // Collect servers matching requested audio mode (sub vs dub)
      const targetBlockClass = audio === 'dub' ? '.ps_-block-dub' : '.ps_-block-sub';
      let $block = $srv(targetBlockClass);
      if (!$block.length && audio === 'dub') {
        // Fallback to sub if dub is missing
        $block = $srv('.ps_-block-sub');
      }

      $block.find('.server-item .btn[data-link-id]').each((_, el) => {
        const linkId = $srv(el).attr('data-link-id');
        const srvName = $srv(el).text().trim() || 'Server';
        const serverType = $srv(el).attr('data-type') || audio;
        if (linkId) {
          servers.push({ linkId, srvName, serverType });
        }
      });

      if (!servers.length) continue;

      const streams = [];
      // Resolve up to 2 top servers in parallel
      const toResolve = servers.slice(0, 2);
      const serverTasks = toResolve.map(async (srv) => {
        try {
          const detail = await fetchJson(
            `${HIANIME_BASE}/ajax/server?get=${encodeURIComponent(srv.linkId)}`,
            {
              headers: {
                'X-Requested-With': 'XMLHttpRequest',
                Referer: watchUrl,
              },
              timeoutMs: 6000,
            }
          );

          const streamUrl = detail?.result?.url || detail?.html;
          if (streamUrl && /^https?:\/\//i.test(streamUrl)) {
            return {
              url: streamUrl,
              title: `HiAnime · ${srv.srvName} (${srv.serverType.toUpperCase()})`,
              quality: 'HD',
              audio: srv.serverType,
              format: 'embed',
              sourceLabel: 'HiAnime',
            };
          }
        } catch {
          return null;
        }
      });

      const resolved = await Promise.all(serverTasks);
      for (const item of resolved) {
        if (item) streams.push(item);
      }

      if (streams.length) {
        return streams;
      }
    } catch {
      // Continue to next query variant
    }
  }

  return [];
}
