/**
 * Unified Scraper Engine Registry & Resolver
 * ===========================================
 * Strictly excludes adult sources. Provides multi-engine resolution across:
 * - HiAnime (Zoro) - English Sub/Dub
 * - AllWish (Goku) - English Sub/Dub mirror
 * - Megaplay - English Sub/Dub, MAL/AniList-id keyed (no title search)
 * - Miruro - English Sub/Dub via its provider API, keyed by Miruro id
 * - AniLibria (Anya) - Russian multi-voice dub & HLS
 * - AniWorld (Sieg) - German Sub/Dub
 */

import * as hianime from './hianime.js';
import * as allwish from './allwish.js';
import * as megaplay from './megaplay.js';
import * as miruro from './miruro.js';
import * as anilibria from './anilibria.js';
import * as aniworld from './aniworld.js';

export const ENGINES = [
  hianime.ENGINE_INFO,
  allwish.ENGINE_INFO,
  megaplay.ENGINE_INFO,
  miruro.ENGINE_INFO,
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
 *   anilistId?: number,
 *   animeId?: string | number,
 *   anilistMeta?: Record<string, any>,
 * }} params
 * `animeId` is the caller's own URL segment and may be a Kitsu, MAL or AniList
 * id, so it is never treated as an AniList id: only an explicit `anilistId` is.
 * @returns {Promise<Array<any>>}
 */
export async function resolveAllStreams({
  title,
  romaji = '',
  episode = 1,
  audio = 'sub',
  lang = 'en',
  malId,
  anilistId,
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

  // General English / Multi resolution: Query HiAnime, AllWish, Megaplay,
  // Miruro and AniLibria in parallel. Megaplay is keyed by MAL id only and
  // Miruro by its own 32-char id, so each answers nothing when the caller has
  // no id in that space.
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
    megaplay.resolveStreams({
      episode: epNum,
      audio,
      malId,
      anilistId,
      anilistMeta,
    }),
    miruro.resolveStreams({
      episode: epNum,
      audio,
      animeId,
      anilistId,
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

  return streams.filter((s) => !isPlaceholderUrl(s?.url));
}

/**
 * True for a player link a site handed out without a real id, such as
 * `streaming.php?id=none&server=none`: it loads an empty player, so it must
 * never be offered (a player would pick it first and show nothing).
 * @param {string} url
 */
export function isPlaceholderUrl(url) {
  try {
    const u = new URL(String(url));
    for (const [key, value] of u.searchParams) {
      if (/^(id|server|ep|episode)$/i.test(key) && /^(none|null|undefined|nan|)$/i.test(value.trim())) return true;
    }
    return /\/(none|null|undefined)(\/|$)/i.test(u.pathname);
  } catch {
    return true;
  }
}
