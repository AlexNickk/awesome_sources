/**
 * AniLibria (Russian Dub & Voiceover) Engine
 * Public REST API: https://api.anilibria.top / https://api.anilibria.app
 */

import { fetchJson } from '../utils/http.js';
import { findBestMatchStrict } from '../utils/matching.js';
import { episodesFailValidation } from '../utils/validation.js';

const API_BASE = 'https://anilibria.top/api/v1';

export const ENGINE_INFO = {
  id: 'anilibria',
  name: 'AniLibria',
  lang: 'ru',
  audio: 'dub',
  description: 'Russian multi-voice anime dubbing with direct HLS playback.',
};

/**
 * Searches AniLibria releases by query string.
 * @param {string} query
 * @returns {Promise<Array<any>>}
 */
export async function searchReleases(query) {
  try {
    const list = await fetchJson(`${API_BASE}/app/search/releases?query=${encodeURIComponent(query)}`, {
      timeoutMs: 8000,
    });
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * Resolves streams for a given anime title and episode number.
 * Uses MAL ID matching or strict title comparison (Rule R8) to avoid wrong anime matches.
 *
 * @param {{
 *   title: string,
 *   romaji?: string,
 *   episode: number,
 *   malId?: number,
 *   anilistMeta?: Record<string, any>,
 * }} params
 * @returns {Promise<Array<any>>}
 */
export async function resolveStreams({ title, romaji = '', episode = 1, malId, anilistMeta = {} }) {
  if (!title && !romaji && !malId) return [];

  const searchQueries = Array.from(new Set([title, romaji, ...(anilistMeta?.synonyms || [])].filter(Boolean)));

  for (const q of searchQueries) {
    try {
      const results = await searchReleases(q);
      if (!results.length) continue;

      let targetRelease = null;
      if (malId) {
        targetRelease = results.find((r) => Number(r?.mal?.id) === Number(malId));
      }

      if (!targetRelease) {
        const formatted = results.map((r) => ({
          ...r,
          title: r?.name?.english || r?.name?.alternative || (r?.alias || '').replace(/-/g, ' '),
        }));
        targetRelease = findBestMatchStrict(formatted, title, romaji, anilistMeta);
      }

      if (!targetRelease?.id) continue;

      const fullRelease = await fetchJson(`${API_BASE}/anime/releases/${targetRelease.id}`, {
        timeoutMs: 8000,
      });
      const episodes = Array.isArray(fullRelease?.episodes) ? fullRelease.episodes : [];

      if (episodesFailValidation(episodes, anilistMeta?.totalEpisodes, anilistMeta, 'AniLibria')) {
        continue;
      }

      const matched = episodes.find((e) => Number(e.ordinal) === Number(episode));
      if (!matched) continue;

      const streams = [];
      if (matched.hls_1080) {
        streams.push({
          url: matched.hls_1080,
          title: `AniLibria 1080p (Russian Dub)`,
          quality: '1080P',
          audio: 'dub',
          format: 'hls',
          sourceLabel: 'AniLibria',
          lang: 'ru',
        });
      }
      if (matched.hls_720) {
        streams.push({
          url: matched.hls_720,
          title: `AniLibria 720p (Russian Dub)`,
          quality: '720P',
          audio: 'dub',
          format: 'hls',
          sourceLabel: 'AniLibria',
          lang: 'ru',
        });
      }
      if (matched.hls_480 && !streams.length) {
        streams.push({
          url: matched.hls_480,
          title: `AniLibria 480p (Russian Dub)`,
          quality: '480P',
          audio: 'dub',
          format: 'hls',
          sourceLabel: 'AniLibria',
          lang: 'ru',
        });
      }

      if (streams.length) return streams;
    } catch {
      // Continue to next search query
    }
  }

  return [];
}
