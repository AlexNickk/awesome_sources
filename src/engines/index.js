/**
 * Unified Scraper Engine Registry & Resolver
 * ===========================================
 * Strictly excludes adult sources. Provides multi-engine resolution across:
 * - HiAnime (Zoro) - English Sub/Dub
 * - AllWish (Goku) - English Sub/Dub mirror
 * - AniLibria (Anya) - Russian multi-voice dub & HLS
 * - AniWorld (Sieg) - German Sub/Dub
 */

import * as hianime from './hianime.js';
import * as allwish from './allwish.js';
import * as anilibria from './anilibria.js';
import * as aniworld from './aniworld.js';

export const ENGINES = [
  hianime.ENGINE_INFO,
  allwish.ENGINE_INFO,
  anilibria.ENGINE_INFO,
  aniworld.ENGINE_INFO,
];

/**
 * Resolves streams for any anime title and episode across available engines.
 * Bounded with parallel execution and fallbacks.
 *
 * @param {{
 *   title: string,
 *   romaji?: string,
 *   episode: number,
 *   audio?: 'sub' | 'dub',
 *   lang?: string,
 *   malId?: number,
 *   animeId?: string | number,
 *   anilistMeta?: Record<string, any>,
 * }} params
 * @returns {Promise<Array<any>>}
 */
export async function resolveAllStreams({
  title,
  romaji = '',
  episode = 1,
  audio = 'sub',
  lang = 'en',
  malId,
  animeId,
  anilistMeta = {},
}) {
  const normTitle = String(title || '').trim();
  const normRomaji = String(romaji || '').trim();
  const epNum = Number(episode) || 1;

  if (lang === 'ru') {
    return anilibria.resolveStreams({
      title: normTitle || normRomaji,
      romaji: normRomaji,
      episode: epNum,
      malId,
      anilistMeta,
    });
  }

  if (lang === 'de') {
    const deStreams = await aniworld.resolveStreams({
      title: normTitle || normRomaji,
      romaji: normRomaji,
      episode: epNum,
      audio,
      anilistMeta,
    });
    if (deStreams.length) return deStreams;
  }

  // General English / Multi resolution: Query HiAnime, AllWish, and AniLibria in parallel.
  const settled = await Promise.allSettled([
    hianime.resolveStreams({
      title: normTitle,
      romaji: normRomaji,
      episode: epNum,
      audio,
      anilistMeta,
    }),
    allwish.resolveStreams({
      title: normTitle,
      romaji: normRomaji,
      episode: epNum,
      audio,
      anilistMeta,
    }),
    anilibria.resolveStreams({
      title: normTitle || normRomaji,
      romaji: normRomaji,
      episode: epNum,
      malId,
      anilistMeta,
    }),
  ]);

  const streams = [];
  for (const res of settled) {
    if (res.status === 'fulfilled' && Array.isArray(res.value)) {
      streams.push(...res.value);
    }
  }

  return streams;
}
