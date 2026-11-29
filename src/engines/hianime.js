/**
 * HiAnime ("Zoro") Engine
 * Extracts streams (sub and dub) from HiAnime endpoints.
 */

import * as cheerio from 'cheerio';
import { fetchHtml, fetchJson } from '../utils/http.js';
import { normalizeTitle } from '../utils/string.js';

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
      const title = $(el).find('.film-name, .d-title').text().trim();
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
      const exact =
        candidates.find((c) => c.title.toLowerCase() === q.toLowerCase()) ||
        candidates.find((c) => normalizeTitle(c.title) === normQ) ||
        candidates.find((c) => normalizeTitle(c.title).includes(normQ)) ||
        candidates[0];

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

      const srvHtml = serverData?.html || serverData?.result || '';
      const $srv = cheerio.load(srvHtml);
      const servers = [];

      $srv('[data-link-id]').each((_, el) => {
        const srvType = $srv(el).attr('data-type') || 'sub';
        servers.push({
          name: $srv(el).text().trim() || 'Server',
          linkId: $srv(el).attr('data-link-id'),
          type: srvType,
        });
      });

      const filtered = servers.filter((s) => s.type === audio);
      const toQuery = filtered.length ? filtered : servers;
      const streams = [];

      for (const s of toQuery.slice(0, 3)) {
        try {
          const sData = await fetchJson(
            `${HIANIME_BASE}/ajax/server?get=${encodeURIComponent(s.linkId)}`,
            {
              headers: {
                'X-Requested-With': 'XMLHttpRequest',
                Referer: watchUrl,
              },
              timeoutMs: 6000,
            }
          );
          const rawUrl = sData?.result?.url || sData?.url;
          if (rawUrl && /^https?:\/\//i.test(rawUrl)) {
            streams.push({
              url: rawUrl,
              title: `HiAnime · ${s.name} (${s.type.toUpperCase()})`,
              quality: 'HD',
              audio: s.type === 'dub' ? 'dub' : 'sub',
              format: 'embed',
              sourceLabel: 'HiAnime',
            });
          }
        } catch {
          // continue to next server
        }
      }

      if (streams.length) return streams;
    } catch {
      // try next search query
    }
  }

  return [];
}
