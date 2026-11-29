/**
 * AniLibria (Russian Dub & Voiceover) Engine
 * Public REST API: https://api.anilibria.top / https://api.anilibria.app
 */

import { fetchJson } from '../utils/http.js';

const API_BASE = 'https://api.anilibria.top/api/v1';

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
  } catch (err) {
    return [];
  }
}

/**
 * Resolves streams for a given anime title and episode number.
 * @param {{ title: string, episode: number, malId?: number }} params
 * @returns {Promise<Array<any>>}
 */
export async function resolveStreams({ title, episode, malId }) {
  if (!title && !malId) return [];

  try {
    const results = await searchReleases(title);
    if (!results.length) return [];

    let targetRelease = null;
    if (malId) {
      targetRelease = results.find((r) => Number(r?.mal?.id) === Number(malId));
    }
    if (!targetRelease) {
      targetRelease = results[0];
    }
    if (!targetRelease?.id) return [];

    const fullRelease = await fetchJson(`${API_BASE}/anime/releases/${targetRelease.id}`, {
      timeoutMs: 8000,
    });
    const episodes = Array.isArray(fullRelease?.episodes) ? fullRelease.episodes : [];
    const matched = episodes.find((e) => Number(e.ordinal) === Number(episode));
    if (!matched) return [];

    const streams = [];
    if (matched.hls_1080) {
      streams.push({
        url: matched.hls_1080,
        title: `AniLibria 1080p (Russian Dub)`,
        quality: '1080P',
        audio: 'dub',
        format: 'hls',
        sourceLabel: 'AniLibria',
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
      });
    }

    return streams;
  } catch {
    return [];
  }
}
