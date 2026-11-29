/**
 * Clean string normalization and matching for anime titles across multiple languages.
 * Follows strict identity matching rules (R8 / R12) to prevent teasers, concept movies,
 * specials, or unrelated anime from substituting full episodes.
 */

export const TEASER_KEYWORDS = [
  'concept movie',
  'concept',
  'teaser',
  'preview',
  'trailer',
  'pv',
  'recap',
  'special',
  'specials',
];

export const GENERIC_EXTRAS = new Set([
  'the',
  'a',
  'an',
  'tv',
  'ona',
  'ova',
  'part',
  'season',
]);

export function normalizeTitle(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Checks if a candidate anime title is a teaser, PV, recap, or concept movie
 * when the user query was for the main series.
 *
 * @param {string} candidateTitle
 * @param {string} requestedQuery
 * @returns {boolean}
 */
export function isUnwantedTeaser(candidateTitle, requestedQuery) {
  const normCandidate = normalizeTitle(candidateTitle);
  const normQuery = normalizeTitle(requestedQuery);
  for (const kw of TEASER_KEYWORDS) {
    if (normCandidate.includes(kw) && !normQuery.includes(kw)) {
      return true;
    }
  }
  return false;
}

/**
 * Extracts core semantic tokens from a title string, ignoring generic extras
 * like "the", "tv", "season".
 *
 * @param {string} str
 * @returns {string[]}
 */
export function coreTokens(str) {
  return normalizeTitle(str)
    .split(' ')
    .filter(Boolean)
    .filter((t) => !GENERIC_EXTRAS.has(t));
}

/**
 * Strict title matching ensuring identical core token sets.
 * Superset of a bare title with extra tokens is rejected unless explicitly requested.
 *
 * @param {string} candidate
 * @param {string} expected
 * @returns {boolean}
 */
export function titlesMatch(candidate, expected) {
  if (!candidate || !expected) return false;
  const normCand = normalizeTitle(candidate);
  const normExp = normalizeTitle(expected);
  if (!normCand || !normExp) return false;

  // Exact normalized match
  if (normCand === normExp) return true;

  // Reject teasers, concept movies, PVs when the query didn't ask for them
  if (isUnwantedTeaser(candidate, expected)) return false;

  const candTokens = coreTokens(candidate);
  const expTokens = coreTokens(expected);

  if (candTokens.length === 0 || expTokens.length === 0) return false;

  // Strict core token equality (identical token count and sequence)
  if (candTokens.length === expTokens.length) {
    return candTokens.every((t, i) => t === expTokens[i]);
  }

  return false;
}
