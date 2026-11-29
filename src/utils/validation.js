/**
 * Episode List Multi-Factor Anti-Mismatch Validator (PILLAR 17)
 * ==============================================================
 * Validates a scraper's parsed episode list against AniList metadata
 * to prevent format mismatches, movie-vs-TV bleeds, and teaser clips.
 */

export const SPECIAL_SHORTS_MAX_MINUTES = 8;

/**
 * Validates an episode list returned by a scraper against expected AniList metadata.
 *
 * @param {Array<any>} episodes - Scraped episode list
 * @param {number|null} totalEpisodes - Expected total episode count
 * @param {{
 *   format?: string,
 *   duration?: number,
 *   totalEpisodes?: number,
 *   aired?: number,
 * }} anilistMeta - Metadata from AniList
 * @param {string} engine - Scraper engine name
 * @returns {boolean} true if the list fails validation (must be rejected)
 */
export function episodesFailValidation(episodes, totalEpisodes, anilistMeta = {}, engine = 'Validator') {
  const eps = Array.isArray(episodes) ? episodes : [];
  const expected = Number.isFinite(parseInt(totalEpisodes, 10)) ? parseInt(totalEpisodes, 10) : null;
  const format = (anilistMeta?.format || '').toUpperCase() || null;
  const duration = Number.isFinite(Number(anilistMeta?.duration)) && anilistMeta?.duration != null
    ? Number(anilistMeta.duration)
    : null;

  // Factor 1: Movie vs TV episode count mismatch
  // A MOVIE (<= 3 eps) that returns a TV-length list is a season bleed.
  if (expected !== null && expected <= 3 && eps.length > expected + 5) {
    return true;
  }

  // Factor 2: Format mismatch (AniList says MOVIE/SPECIAL but list is TV-length)
  if (format && ['MOVIE', 'SPECIAL'].includes(format) && eps.length > 5) {
    const isShortsPack = format === 'SPECIAL' && duration !== null && duration <= SPECIAL_SHORTS_MAX_MINUTES;
    if (isShortsPack && expected !== null && eps.length > expected * 1.5 + 1) {
      return true;
    }
    if (isShortsPack) {
      return false; // Legitimate shorts pack
    }
    return true;
  }

  // Factor 3: Aired count guard (far more episodes returned than aired)
  const aired = Number.isFinite(Number(anilistMeta?.aired)) && anilistMeta?.aired > 0
    ? Number(anilistMeta.aired)
    : null;
  if (aired !== null && eps.length > aired * 1.5 + 3) {
    return true;
  }

  return false;
}
