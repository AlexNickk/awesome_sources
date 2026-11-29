/**
 * HiAnime ("Zoro") Engine
 * Extracts streams (sub and dub) from HiAnime endpoints.
 */

import * as cheerio from 'cheerio';
import { fetchHtml, fetchJson } from '../utils/http.js';
import { normalizeTitle, titlesMatch } from '../utils/string.js';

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
 * @returns {Promise<Array<any>>}
 */
export async function searchAnime(query) {
  if (!query) return [];
  try {
    const html = await fetchHtml(`${HIANIME_BASE}/filter?keyword=${encodeURIComponent(query)}`, {
      headers: { Referer: `${HIANIME_BASE}/` },
      timeoutMs: 8000,
    });

    const $ = cheerio.load(html);
    const results = [];

    $('.flw-item').each((_, el) => {
      const tip = $(el).attr('data-tip') || '';
      const href = $(el).find('a.film-poster-ahref').attr('href') || '';
      const slugMatch = href.match(/\/anime\/([^"?]+)/);
      const slug = slugMatch ? slugMatch[1] : '';
      const title = $(el).find('.film-name, .d-title').text().trim();
      const subCount = parseInt($(el).find('.tick-sub').text().trim(), 10) || 0;
      const dubCount = parseInt($(el).find('.tick-dub').text().trim(), 10) || 0;

      if (title && (tip || slug)) {
        results.push({
          id: tip,
          slug,
          title,
          hasSub: subCount > 0,
          hasDub: dubCount > 0,
        });
      }
    });

    return results;
  } catch {
    return [];
  }
}

/**
 * Gets episode list for a HiAnime anime ID.
 * @param {string} animeId
 * @returns {Promise<Array<{ number: number, episodeId: string, title: string }>>}
 */
export async function getEpisodes(animeId) {
  if (!animeId) return [];
  try {
    const data = await fetchJson(`${HIANIME_BASE}/ajax/v2/episode/list/${animeId}`, {
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        Referer: `${HIANIME_BASE}/`,
      },
      timeoutMs: 8000,
    });

    const html = data?.html || data?.result || '';
    const $ = cheerio.load(html);
    const episodes = [];

    $('.ssl-item.ep-item').each((_, el) => {
      const num = parseInt($(el).attr('data-number'), 10);
      const episodeId = $(el).attr('data-id');
      const title = $(el).attr('title') || $(el).text().trim();
      if (num && episodeId) {
        episodes.push({ number: num, episodeId, title });
      }
    });

    return episodes;
  } catch {
    return [];
  }
}

/**
 * Gets stream embed/iframe or sources for an episode ID.
 * @param {string} episodeId
 * @param {'sub' | 'dub'} audio
 * @returns {Promise<Array<any>>}
 */
export async function getEpisodeStreams(episodeId, audio = 'sub') {
  if (!episodeId) return [];
  try {
    const serverData = await fetchJson(`${HIANIME_BASE}/ajax/v2/server/list/${episodeId}`, {
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        Referer: `${HIANIME_BASE}/`,
      },
      timeoutMs: 8000,
    });

    const html = serverData?.html || serverData?.result || '';
    const $ = cheerio.load(html);
    const servers = [];

    $(`a[data-type="${audio}"]`).each((_, el) => {
      const linkId = $(el).attr('data-link-id');
      const serverName = $(el).text().trim() || 'Server';
      if (linkId) {
        servers.push({ linkId, serverName });
      }
    });

    if (!servers.length) {
      // Fallback to any audio type
      $('a[data-link-id]').each((_, el) => {
        const linkId = $(el).attr('data-link-id');
        const serverName = $(el).text().trim() || 'Server';
        if (linkId) servers.push({ linkId, serverName });
      });
    }

    const streams = [];
    for (const server of servers.slice(0, 2)) {
      try {
        const streamData = await fetchJson(`${HIANIME_BASE}/ajax/v2/server?id=${server.linkId}`, {
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
            Referer: `${HIANIME_BASE}/`,
          },
          timeoutMs: 6000,
        });

        const embedUrl = streamData?.url || streamData?.link || streamData?.result?.url || '';
        if (embedUrl && /^https?:\/\//i.test(embedUrl)) {
          streams.push({
            url: embedUrl,
            title: `HiAnime · ${server.serverName} (${audio.toUpperCase()})`,
            quality: 'Auto',
            audio,
            format: 'embed',
            sourceLabel: 'HiAnime',
          });
        }
      } catch {
        // try next server
      }
    }

    return streams;
  } catch {
    return [];
  }
}

/**
 * Resolves streams for a given anime title and episode number.
 * @param {{ title: string, episode: number, audio?: 'sub' | 'dub' }} params
 * @returns {Promise<Array<any>>}
 */
export async function resolveStreams({ title, episode, audio = 'sub' }) {
  if (!title) return [];
  try {
    const list = await searchAnime(title);
    if (!list.length) return [];

    const matched = list.find((item) => titlesMatch(item.title, title)) || list[0];
    if (!matched?.id) return [];

    const epList = await getEpisodes(matched.id);
    const targetEp = epList.find((e) => e.number === Number(episode));
    if (!targetEp?.episodeId) return [];

    return await getEpisodeStreams(targetEp.episodeId, audio);
  } catch {
    return [];
  }
}
