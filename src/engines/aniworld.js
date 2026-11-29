/**
 * AniWorld ("Sieg") Engine
 * German Dubbed and Subbed anime episodes.
 */

import * as cheerio from 'cheerio';
import { fetchHtml, fetchJson } from '../utils/http.js';
import { titlesMatch } from '../utils/string.js';

const ANIWORLD_BASE = 'https://aniworld.to';

export const ENGINE_INFO = {
  id: 'aniworld',
  name: 'AniWorld (Sieg)',
  lang: 'de',
  audio: 'dub',
  description: 'German dub and sub streams via AniWorld.',
};

export async function searchAnime(query) {
  if (!query) return [];
  try {
    const data = await fetchJson(`${ANIWORLD_BASE}/ajax/search`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: `keyword=${encodeURIComponent(query)}`,
      timeoutMs: 8000,
    });
    return (Array.isArray(data) ? data : []).map((item) => ({
      title: item.title,
      link: item.link,
      description: item.description,
    }));
  } catch {
    return [];
  }
}

export async function resolveStreams({ title, episode, audio = 'dub' }) {
  if (!title) return [];
  try {
    const list = await searchAnime(title);
    if (!list.length) return [];
    const matched = list.find((it) => titlesMatch(it.title, title)) || list[0];
    if (!matched?.link) return [];

    const epUrl = `${ANIWORLD_BASE}${matched.link}/staffel-1/episode-${episode}`;
    const html = await fetchHtml(epUrl, { timeoutMs: 8000 });
    const $ = cheerio.load(html);

    const streams = [];
    // data-lang-key="1" is German Dub, "3" is German Sub
    const langKey = audio === 'sub' ? '3' : '1';

    $(`li[data-lang-key="${langKey}"], li[data-link-target]`).each((_, el) => {
      const redirectPath = $(el).attr('data-link-target');
      const hoster = $(el).find('h4').text().trim() || 'Hoster';
      if (redirectPath && streams.length < 3) {
        streams.push({
          url: `${ANIWORLD_BASE}${redirectPath}`,
          title: `AniWorld · ${hoster} (German ${audio.toUpperCase()})`,
          quality: 'Auto',
          audio,
          format: 'embed',
          sourceLabel: 'AniWorld',
        });
      }
    });

    return streams;
  } catch {
    return [];
  }
}
