/**
 * AllWish ("Goku") Engine
 * English Sub and Dub mirror.
 */

import { fetchHtml, fetchJson } from '../utils/http.js';
import { findBestMatchStrict } from '../utils/matching.js';
import { episodesFailValidation } from '../utils/validation.js';

const ALLWISH_BASE = 'https://all-wish.me';

export const ENGINE_INFO = {
  id: 'allwish',
  name: 'AllWish (Goku)',
  lang: 'en',
  audio: 'sub',
  description: 'Fast English sub and dub mirror.',
};

export async function searchAnime(query) {
  if (!query) return [];
  try {
    const html = await fetchHtml(`${ALLWISH_BASE}/search?keyword=${encodeURIComponent(query)}`, {
      timeoutMs: 8000,
    });

    const itemRegex = /<div class="item">([\s\S]*?)<\/div>\s*<\/div>\s*<\/div>/g;
    let match;
    const results = [];

    while ((match = itemRegex.exec(html)) !== null) {
      const cardHtml = match[1];
      const posterMatch = cardHtml.match(/<a class="poster[^"]*"\s+href="([^"]+)"\s+data-tip="([^"]+)"/);
      if (!posterMatch) continue;

      const id = posterMatch[2];
      const titleMatch = cardHtml.match(/<div class="name">\s*<a[^>]*>\s*([\s\S]*?)\s*<\/a>/);
      const title = titleMatch ? titleMatch[1].trim().replace(/\s+/g, ' ') : '';

      if (title && id) {
        results.push({ id, title });
      }
    }
    return results;
  } catch {
    return [];
  }
}

export async function getEpisodes(animeId) {
  if (!animeId) return [];
  try {
    const data = await fetchJson(`${ALLWISH_BASE}/ajax/episode/list/${animeId}`, {
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      timeoutMs: 8000,
    });
    const html = data?.result || '';
    const epRegex = /<a\s+([^>]*?)>/g;
    let match;
    const episodes = [];

    while ((match = epRegex.exec(html)) !== null) {
      const attrs = match[1];
      if (!attrs.includes('data-ids=')) continue;
      const slug = (attrs.match(/data-slug="([^"]+)"/) || [])[1];
      const dataIds = ((attrs.match(/data-ids="([^"]+)"/) || [])[1] || '').replace(/\s+/g, '');
      const num = parseFloat(slug) || episodes.length + 1;
      if (dataIds) {
        episodes.push({ number: num, dataIds });
      }
    }
    return episodes;
  } catch {
    return [];
  }
}

export async function getServers(dataIds) {
  try {
    const data = await fetchJson(`${ALLWISH_BASE}/ajax/server/list?servers=${encodeURIComponent(dataIds)}`, {
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      timeoutMs: 8000,
    });
    const html = data?.result || '';
    const serverTypes = html.split(/class="server-type type[^>]*data-type="([^"]+)"/);
    const results = { sub: [], dub: [] };

    for (let i = 1; i < serverTypes.length; i += 2) {
      const type = serverTypes[i];
      const sectionHtml = serverTypes[i + 1] || '';
      const serverRegex = /<div class="server"([^>]*?)>[\s\S]*?<span>([^<]+)<\/span>/g;
      let match;
      while ((match = serverRegex.exec(sectionHtml)) !== null) {
        const attrs = match[1];
        const name = match[2].trim();
        const linkIdMatch = attrs.match(/data-link-id="([^"]*)"/);
        if (linkIdMatch && !name.startsWith('Server-')) {
          const linkId = linkIdMatch[1].replace(/\s+/g, '');
          if (results[type]) results[type].push({ linkId, name });
        }
      }
    }
    return results;
  } catch {
    return { sub: [], dub: [] };
  }
}

export async function resolveStreams({ title, romaji = '', episode = 1, audio = 'sub', anilistMeta = {} }) {
  const searchQueries = Array.from(new Set([title, romaji, ...(anilistMeta?.synonyms || [])].filter(Boolean)));
  if (!searchQueries.length) return [];

  for (const q of searchQueries) {
    try {
      const list = await searchAnime(q);
      if (!list.length) continue;

      const matched = findBestMatchStrict(list, title, romaji, anilistMeta);
      if (!matched?.id) continue;

      const epList = await getEpisodes(matched.id);
      if (episodesFailValidation(epList, anilistMeta?.totalEpisodes, anilistMeta, 'AllWish')) {
        continue;
      }

      const target = epList.find((e) => e.number === Number(episode));
      if (!target?.dataIds) continue;

      const servers = await getServers(target.dataIds);
      const serverList = (servers[audio] && servers[audio].length) ? servers[audio] : (servers.sub || []);
      const streams = [];

      for (const s of serverList.slice(0, 2)) {
        try {
          const streamData = await fetchJson(`${ALLWISH_BASE}/ajax/server?get=${encodeURIComponent(s.linkId)}`, {
            headers: { 'X-Requested-With': 'XMLHttpRequest' },
            timeoutMs: 6000,
          });
          const url = streamData?.result?.url || '';
          if (url && /^https?:\/\//i.test(url)) {
            streams.push({
              url,
              title: `AllWish · ${s.name} (${audio.toUpperCase()})`,
              quality: 'Auto',
              audio,
              format: 'embed',
              sourceLabel: 'AllWish',
            });
          }
        } catch {
          // continue to next server
        }
      }

      if (streams.length) return streams;
    } catch {
      // continue to next query
    }
  }

  return [];
}
