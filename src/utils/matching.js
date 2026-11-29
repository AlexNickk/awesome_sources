/**
 * Advanced String Similarity & Anime Identity Resolution
 * ========================================================
 * Implements battle-tested precision matching algorithms and safeguards:
 * - PILLAR 2: Unconditional Sequel Penalty (-0.8)
 * - PILLAR 3a & 3b: Sequel Injection and Base Bleed Guards (-1.0)
 * - PILLAR 4: Short-Title Subset Protection (-0.5)
 * - PILLAR 7: Weak-Match Rejection Floor (0.6)
 * - Rule R8 / R12: Teaser & Concept Movie Exclusion
 * - Sub-series & format penalties (OVA, ONA, MOVIE vs TV)
 * - Remake episode-count and release year disambiguation
 */

export const PRIMARY_SIMILARITY_FLOOR = 0.6;

export const ALLOWED_EXTRAS = new Set([
  'tv', 'movie', 'dub', 'sub', 'ova', 'ona', 'special', 'series', 'part', 'season',
  'ver', 'version', 'uncensored', 'censored', 'uncut', 'remastered',
  'bd', 'bluray', 'hd', 'raw', 'complete', 'edition', 'extended', 'the',
]);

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

const SUBSERIES_MARKERS = [
  [/\bspecials?\b/i, 'SPECIAL'],
  [/\brecap\b/i, 'SPECIAL'],
  [/\bpicture\s+drama\b/i, 'SPECIAL'],
  [/\bova\b/i, 'OVA'],
  [/\bona\b/i, 'ONA'],
  [/\b(movie|film)\b/i, 'MOVIE'],
];

const SEQUEL_REMAINDER = new Set([
  'arc', 'pian', 'hen', 'zero', 'chapter', 'saga', 'final', 'finale',
  'sequel', 'returns', 'ii', 'iii', 'iv', 'vi', 'vii', 'viii', 'ix',
  '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th',
]);

/**
 * Calculates Sørensen-Dice bigram similarity coefficient (0 to 1).
 */
export function compareTwoStrings(first, second) {
  if (!first || !second) return 0;
  first = String(first).replace(/\s+/g, '');
  second = String(second).replace(/\s+/g, '');

  if (first === second) return 1;
  if (first.length < 2 || second.length < 2) return 0;

  const firstBigrams = new Map();
  for (let i = 0; i < first.length - 1; i++) {
    const bigram = first.substring(i, i + 2);
    firstBigrams.set(bigram, (firstBigrams.get(bigram) || 0) + 1);
  }

  let intersectionSize = 0;
  for (let i = 0; i < second.length - 1; i++) {
    const bigram = second.substring(i, i + 2);
    const count = firstBigrams.get(bigram) || 0;
    if (count > 0) {
      firstBigrams.set(bigram, count - 1);
      intersectionSize++;
    }
  }

  return (2.0 * intersectionSize) / (first.length + second.length - 2);
}

/**
 * Robust HTML entity decoder.
 */
export function decodeEntities(s) {
  let out = String(s || '');
  for (let i = 0; i < 3; i++) {
    const next = out
      .replace(/&#0*39;|&apos;/gi, "'")
      .replace(/&quot;/gi, '"')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&#(\d{1,6});/g, (_, n) => String.fromCodePoint(Number(n)))
      .replace(/&#x([0-9a-f]{1,6});/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&amp;/gi, '&');
    if (next === out) break;
    out = next;
  }
  return out;
}

export function cleanTitle(title) {
  if (!title) return '';
  return decodeEntities(title)
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeTitle(str) {
  return cleanTitle(str).toLowerCase();
}

/**
 * Checks if a candidate title is an unwanted teaser, PV, or trailer
 * when the target query was for the main series.
 */
export function isUnwantedTeaser(candidateTitle, requestedQuery) {
  const normCand = normalizeTitle(candidateTitle);
  const normQuery = normalizeTitle(requestedQuery);
  for (const kw of TEASER_KEYWORDS) {
    if (normCand.includes(kw) && !normQuery.includes(kw)) {
      return true;
    }
  }
  return false;
}

/**
 * Penalty when candidate advertises a franchise sub-entry whose format contradicts AniList.
 */
export function subSeriesPenalty(itemTitle, anilistFormat) {
  if (!anilistFormat) return 0;
  for (const [re, impliedFormat] of SUBSERIES_MARKERS) {
    if (re.test(itemTitle) && impliedFormat !== anilistFormat) {
      return 0.45;
    }
  }
  return 0;
}

/**
 * Core meaningful tokens, dropping ALLOWED_EXTRAS suffixes.
 */
export function coreTokens(title) {
  if (!title) return [];
  return title
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 0 && !ALLOWED_EXTRAS.has(t));
}

export function normalizeRomanNumerals(str) {
  if (!str) return '';
  return str
    .replace(/\b(season|part|s)\s*1\b/gi, ' 1 ')
    .replace(/\b(season|part|s)\s*2\b/gi, ' 2 ')
    .replace(/\b(season|part|s)\s*3\b/gi, ' 3 ')
    .replace(/\b(season|part|s)\s*4\b/gi, ' 4 ')
    .replace(/\b(season|part|s)\s*5\b/gi, ' 5 ')
    .replace(/\b(2nd|second)\s*(season|part)?\b/gi, ' 2 ')
    .replace(/\b(3rd|third)\s*(season|part)?\b/gi, ' 3 ')
    .replace(/\b(4th|fourth)\s*(season|part)?\b/gi, ' 4 ')
    .replace(/\b(5th|fifth)\s*(season|part)?\b/gi, ' 5 ')
    .replace(/\bii\b/gi, ' 2 ')
    .replace(/\biii\b/gi, ' 3 ')
    .replace(/\biv\b/gi, ' 4 ')
    .replace(/\bv\b/gi, ' 5 ')
    .replace(/\bvi\b/gi, ' 6 ')
    .replace(/\bvii\b/gi, ' 7 ')
    .replace(/\bviii\b/gi, ' 8 ')
    .replace(/\bix\b/gi, ' 9 ')
    .replace(/\bx\b/gi, ' 10 ');
}

/**
 * Extracts numbers with bare-year filtering (Year Nuke).
 */
export function extractNumbers(str) {
  if (!str) return [];
  const norm = normalizeRomanNumerals(str);
  const re = /((?:season|part|s|series)\s*)?(\d+)/gi;
  const out = [];
  let m;
  while ((m = re.exec(norm)) !== null) {
    const prefix = (m[1] || '').toLowerCase();
    const num = parseInt(m[2], 10);
    if (!Number.isFinite(num)) continue;
    const isBareYear = num >= 1900 && num <= 2100 && !prefix;
    if (!isBareYear) out.push(num);
  }
  return Array.from(new Set(out));
}

export function extractYear(str) {
  if (!str) return null;
  const s = String(str).trim();
  if (/^\d{4}$/.test(s)) {
    const y = parseInt(s, 10);
    return y >= 1900 && y <= 2099 ? y : null;
  }
  const m = s.match(/\b(19\d{2}|20\d{2})\b/);
  return m ? parseInt(m[1], 10) : null;
}

export function isShortFormOf(itemTitle, targetTitle) {
  const itemCore = coreTokens(itemTitle);
  if (itemCore.length < 2) return false;
  const targetCore = coreTokens(targetTitle);
  if (targetCore.length <= itemCore.length) return false;
  const needle = ` ${itemCore.join(' ')} `;
  if (!` ${targetCore.join(' ')} `.includes(needle)) return false;
  return !isParentSeasonOf(itemTitle, targetTitle);
}

export function isParentSeasonOf(itemTitle, targetTitle) {
  const itemCore = coreTokens(itemTitle);
  const targetCore = coreTokens(targetTitle);
  if (itemCore.length === 0) return false;
  const squashed = itemCore.join('');
  for (let start = 0; start < targetCore.length; start++) {
    for (let end = start + 1; end <= targetCore.length; end++) {
      if (targetCore.slice(start, end).join('') !== squashed) continue;
      const rest = [...targetCore.slice(0, start), ...targetCore.slice(end)];
      if (rest.length === 0) return false;
      return rest.some((t) => SEQUEL_REMAINDER.has(t) || /^\d+$/.test(t));
    }
  }
  return false;
}

/**
 * Strict anime search result matcher.
 *
 * @param {Array<{ title: string, [key: string]: any }>} results
 * @param {string} cleanEn - Canonical English title
 * @param {string} cleanRo - Canonical Romaji title
 * @param {{
 *   year?: number,
 *   format?: string,
 *   totalEpisodes?: number,
 *   aired?: number,
 *   duration?: number,
 *   synonyms?: string[],
 * }} anilistMeta
 * @returns {{ title: string, [key: string]: any } | null}
 */
export function findBestMatchStrict(results, cleanEn, cleanRo, anilistMeta = {}) {
  if (!Array.isArray(results) || results.length === 0) return null;

  const targetEn = (cleanEn || '').toLowerCase().trim();
  const targetRo = (cleanRo || '').toLowerCase().trim();

  const knownTitles = new Set();
  if (targetEn) knownTitles.add(targetEn);
  if (targetRo) knownTitles.add(targetRo);

  const synonyms = Array.isArray(anilistMeta?.synonyms) ? anilistMeta.synonyms : [];
  for (const syn of synonyms) {
    const cl = cleanTitle(syn).toLowerCase();
    if (cl.length > 2) knownTitles.add(cl);
  }

  const anilistYear = anilistMeta?.year || null;
  const anilistFormat = (anilistMeta?.format || '').toUpperCase() || null;
  const anilistEpisodes = anilistMeta?.totalEpisodes || null;

  // 1. Exact English Title match check (highest confidence)
  if (targetEn) {
    for (const item of results) {
      const itemTitle = cleanTitle(item.title).toLowerCase();
      if (itemTitle === targetEn) {
        if (isUnwantedTeaser(item.title, targetEn)) continue;
        const itemYear = extractYear(item.year || item.releaseDate || item.title || '');
        if (anilistYear && itemYear && Math.abs(anilistYear - itemYear) > 1) {
          continue;
        }
        return item;
      }
    }
  }

  // 2. Exact match check against all known titles
  for (const item of results) {
    const itemTitle = cleanTitle(item.title).toLowerCase();
    if (knownTitles.has(itemTitle)) {
      if (isUnwantedTeaser(item.title, targetEn || targetRo)) continue;
      const itemYear = extractYear(item.year || item.releaseDate || item.title || '');
      if (anilistYear && itemYear && Math.abs(anilistYear - itemYear) > 1) {
        continue;
      }
      if (anilistFormat && ['MOVIE', 'OVA', 'SPECIAL'].includes(anilistFormat)) {
        if (itemTitle.includes('(tv)') || itemTitle.includes('tv series') || itemTitle.includes('season')) {
          continue;
        }
      }
      return item;
    }
  }

  // 2b. Disambiguate remakes / reboots by episode count (e.g. Hunter x Hunter 2011 with 148 eps vs 1999 with 62 eps)
  const withoutYear = (t) => t.replace(/\s+(?:19|20)\d{2}$/, '').trim();
  const baseEn = withoutYear(targetEn);
  const baseRo = withoutYear(targetRo);
  const wantEps = anilistEpisodes || anilistMeta?.aired || null;
  if (wantEps && (baseEn !== targetEn || baseRo !== targetRo)) {
    const counted = results
      .filter((item) => {
        const t = cleanTitle(item.title).toLowerCase();
        return (t === baseEn || t === baseRo) && !isUnwantedTeaser(item.title, targetEn || targetRo);
      })
      .map((item) => ({ item, n: Number(item.subCount ?? item.episodes ?? item.eps) }))
      .filter((x) => Number.isFinite(x.n) && x.n > 0)
      .sort((a, b) => Math.abs(a.n - wantEps) - Math.abs(b.n - wantEps));
    if (counted.length && Math.abs(counted[0].n - wantEps) <= Math.max(2, Math.round(wantEps * 0.1))) {
      return counted[0].item;
    }
  }

  // Extract target numbers for season/number matching
  const enNumbers = extractNumbers(targetEn);
  const roNumbers = extractNumbers(targetRo);
  const targetNumbers = Array.from(new Set([...enNumbers, ...roNumbers]));

  let bestMatch = null;
  let bestScore = -1;

  for (const item of results) {
    const rawTitle = item.title || '';
    const itemTitle = cleanTitle(rawTitle).toLowerCase();
    const normItemTitle = normalizeRomanNumerals(itemTitle);

    // Hard reject unwanted teasers/concept movies
    if (isUnwantedTeaser(rawTitle, targetEn || targetRo)) {
      continue;
    }

    // Score against all known titles
    let maxScore = 0;
    for (const known of knownTitles) {
      const normKnown = normalizeRomanNumerals(known);
      const score = compareTwoStrings(normKnown, normItemTitle);
      if (score > maxScore) maxScore = score;
    }

    // Exact substring bonus
    for (const known of knownTitles) {
      const normKnown = normalizeRomanNumerals(known);
      if (normItemTitle.includes(normKnown) || normKnown.includes(normItemTitle)) {
        maxScore += 0.15;
        break;
      }
    }

    // Short-form bonus (e.g. "Chuhai Lips [UNCENSORED]" for "Chuhai Lips Canned Flavor...")
    const isShortForm = Array.from(knownTitles).some((known) => isShortFormOf(itemTitle, known));
    if (isShortForm) maxScore += 0.2;

    // Parent season penalty
    if ([targetEn, targetRo].some((t) => t && isParentSeasonOf(itemTitle, t))) {
      maxScore -= 0.8;
    }

    // PILLAR 4: SHORT-TITLE SUBSET PROTECTION
    for (const known of knownTitles) {
      const targetCore = coreTokens(known);
      if (targetCore.length === 0 || targetCore.length > 3) continue;
      const itemCore = coreTokens(itemTitle);
      if (itemCore.length <= targetCore.length) continue;
      const isSubset = targetCore.every((t) => itemCore.includes(t));
      if (!isSubset) continue;

      // If the candidate carries a subtitle after a colon/dash and its base title matches target,
      // it is a legitimate arc subtitle (e.g. "Solo Leveling Season 2: Arise from the Shadow"),
      // NOT an unrelated over-match like "Air" -> "Air Gear".
      const colSplit = rawTitle.split(/\s*:\s*|\s+[-–]\s+/);
      if (colSplit.length > 1) {
        const baseCore = coreTokens(colSplit[0]);
        if (baseCore.length === targetCore.length && targetCore.every((t, i) => t === baseCore[i])) {
          continue;
        }
      }

      // Candidate introduces extra non-extra tokens beyond the target -> over-match
      maxScore -= 0.5;
      break;
    }

    // PILLAR 7: WEAK-MATCH REJECTION FLOOR
    const primaryCores = [];
    if (targetEn) primaryCores.push(targetEn);
    if (targetRo && targetRo !== targetEn) primaryCores.push(targetRo);
    let primaryBest = 0;
    for (const pc of primaryCores) {
      const s = compareTwoStrings(pc, itemTitle);
      if (s > primaryBest) primaryBest = s;
    }
    if (primaryBest < PRIMARY_SIMILARITY_FLOOR && !isShortForm) {
      maxScore -= 1.0;
    }

    // Season / Number Penalties
    const itemNumbers = extractNumbers(itemTitle);

    // PILLAR 2: UNCONDITIONAL SEQUEL PENALTY (-0.8)
    if (targetNumbers.length === 0) {
      const sequelMarkerMatch = /\b(\d+(?:st|nd|rd|th)\s+season|\d+(?:st|nd|rd|th)\s+part|season\s+\d+|part\s+\d+|\bii\b|\biii\b|\biv\b|\bv\b|\bvi\b|\bvii\b|\bviii\b|\bix\b|\bx\b)\b/i.test(itemTitle);
      const isMovieOrOvaStrict = (anilistFormat && ['MOVIE', 'OVA', 'SPECIAL'].includes(anilistFormat)) ||
                                 /\b(movie|film|ova|special)\b/i.test(itemTitle);
      if (sequelMarkerMatch && !isMovieOrOvaStrict) {
        maxScore -= 0.8;
      }
      const itemCoreTokens = coreTokens(itemTitle);
      const lastToken = itemCoreTokens[itemCoreTokens.length - 1] || '';
      if (!sequelMarkerMatch && !isMovieOrOvaStrict && /^([2-9]|1[0-9])$/.test(lastToken)) {
        maxScore -= 0.8;
      }
    }

    // PILLAR 3a: SEQUEL BLEED GUARD (-1.0)
    if (targetNumbers.length > 0) {
      const targetSet = new Set(targetNumbers);
      const injectedSequels = itemNumbers.filter((n) => n > 1 && !targetSet.has(n));
      if (injectedSequels.length > 0) {
        maxScore -= 1.0;
      }
    }

    // PILLAR 3b: BASE BLEED GUARD (-1.0)
    if (targetNumbers.length > 0) {
      const missingSequels = targetNumbers.filter((n) => n > 1 && !itemNumbers.includes(n));
      if (missingSequels.length > 0) {
        maxScore -= 1.0;
      }
    }

    if (targetNumbers.length > 0) {
      const hasMatchingNumber = targetNumbers.some((num) => itemNumbers.includes(num));
      if (!hasMatchingNumber) {
        maxScore -= 0.5;
      }
    } else {
      if (itemNumbers.length > 0) {
        const isMovieOrOva = (anilistFormat && ['MOVIE', 'OVA', 'SPECIAL', 'ONA'].includes(anilistFormat)) ||
                             /\b(movie|film|ova|special)\b/i.test(itemTitle);
        const hasStrongTitleMatch = maxScore >= 0.45 ||
                                    (targetEn && targetEn.length > 5 && (itemTitle.includes(targetEn) || targetEn.includes(itemTitle))) ||
                                    (targetRo && targetRo.length > 5 && (itemTitle.includes(targetRo) || targetRo.includes(itemTitle)));
        if (!isMovieOrOva && !hasStrongTitleMatch) {
          maxScore -= 0.5;
        }
      }
    }

    // YEAR VALIDATION
    const itemYear = extractYear(item.year || item.releaseDate || item.title || '');
    if (anilistYear && itemYear) {
      const yearDiff = Math.abs(anilistYear - itemYear);
      if (yearDiff === 0) {
        maxScore += 0.15;
      } else if (yearDiff === 1) {
        maxScore += 0.05;
      } else {
        maxScore -= 0.4;
      }
    }

    // FORMAT VALIDATION
    const itemType = (item.type || item.format || '').toUpperCase();
    if (anilistFormat && itemType) {
      const anilistIsMovie = anilistFormat === 'MOVIE';
      const itemIsMovie = itemType === 'MOVIE';
      if (anilistIsMovie !== itemIsMovie) {
        maxScore -= 0.3;
      }
    }

    // SUB-SERIES GUARD
    maxScore -= subSeriesPenalty(itemTitle, anilistFormat);

    if (maxScore > bestScore) {
      bestScore = maxScore;
      bestMatch = item;
    }
  }

  // Strict confidence threshold (0.45)
  if (bestScore < 0.45) {
    return null;
  }

  return bestMatch;
}
