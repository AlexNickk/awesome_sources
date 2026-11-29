import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findBestMatchStrict,
  compareTwoStrings,
  cleanTitle,
  normalizeTitle,
  extractNumbers,
  isUnwantedTeaser,
  subSeriesPenalty,
} from '../src/utils/matching.js';
import { episodesFailValidation, SPECIAL_SHORTS_MAX_MINUTES } from '../src/utils/validation.js';

function makeCandidate(title, extra = {}) {
  return {
    id: extra.id || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    title,
    type: extra.type || 'TV',
    year: extra.year || 2020,
    ...extra,
  };
}

// ── PILLAR 0: extractNumbers & Year Nuke ─────────────────────────────
test('[Pillar 0] extractNumbers filters bare years and extracts seasons', () => {
  assert.deepEqual(extractNumbers('Mewtwo 1998'), []);
  assert.deepEqual(extractNumbers('Spring 2024 Special'), []);
  assert.deepEqual(extractNumbers('Jujutsu Kaisen Season 2'), [2]);
  assert.deepEqual(extractNumbers('Jujutsu Kaisen 2nd Season'), [2]);
  assert.deepEqual(extractNumbers('Jujutsu Kaisen II'), [2]);
  assert.deepEqual(extractNumbers('Mob Psycho 100'), [100]);
  assert.deepEqual(extractNumbers('Mob Psycho 100 Season 1'), [100, 1]);
});

// ── PILLAR 2: Unconditional Sequel Penalty (-0.8) ───────────────────
test('[Pillar 2] Season 1 query beats Season 2 candidate unconditionally', () => {
  const results = [
    makeCandidate('Jujutsu Kaisen', { id: 'jjk-s1', year: 2020 }),
    makeCandidate('Jujutsu Kaisen 2nd Season', { id: 'jjk-s2', year: 2023 }),
    makeCandidate('Jujutsu Kaisen Season 2', { id: 'jjk-s2b', year: 2023 }),
  ];

  const meta = { titleEn: 'Jujutsu Kaisen', titleRo: 'Jujutsu Kaisen', format: 'TV', year: 2020 };
  const best = findBestMatchStrict(results, 'Jujutsu Kaisen', 'Jujutsu Kaisen', meta);
  assert.ok(best);
  assert.equal(best.id, 'jjk-s1');
});

test('[Pillar 2] Sequel penalty rejects S2 even when S2 is the ONLY candidate', () => {
  const results = [
    makeCandidate('Jujutsu Kaisen 2nd Season', { id: 'jjk-s2-only', year: 2023 }),
  ];

  const meta = { titleEn: 'Jujutsu Kaisen', titleRo: 'Jujutsu Kaisen', format: 'TV', year: 2020 };
  const best = findBestMatchStrict(results, 'Jujutsu Kaisen', 'Jujutsu Kaisen', meta);
  assert.equal(best, null, 'S2 must not be served when S1 is requested');
});

// ── PILLARS 3a & 3b: Bleed Guards (-1.0) ────────────────────────────
test('[Pillar 3a & 3b] Bleed guards prevent season injection and base bleed', () => {
  // Sequel injection: Target is S1, candidate is S2
  const resultsS1 = [makeCandidate('Demon Slayer Season 2', { id: 'ds-s2' })];
  const bestS1 = findBestMatchStrict(resultsS1, 'Demon Slayer Season 1', 'Kimetsu no Yaiba Season 1', { format: 'TV' });
  assert.equal(bestS1, null);

  // Base bleed: Target is S2, candidate is S1
  const resultsS2 = [makeCandidate('Demon Slayer Season 1', { id: 'ds-s1' })];
  const bestS2 = findBestMatchStrict(resultsS2, 'Demon Slayer Season 2', 'Kimetsu no Yaiba Season 2', { format: 'TV' });
  assert.equal(bestS2, null);
});

// ── PILLAR 4: Short-Title Subset Protection ─────────────────────────
test('[Pillar 4] Short title subset protection rejects over-matching', () => {
  const results = [
    makeCandidate('Air Gear', { id: 'air-gear' }),
    makeCandidate('Dirty Pair', { id: 'dirty-pair' }),
    makeCandidate('Fairy Tail', { id: 'fairy-tail' }),
  ];

  const best = findBestMatchStrict(results, 'Air', 'AIR', { format: 'TV', totalEpisodes: 13, year: 2005 });
  assert.equal(best, null, 'Air must not match Air Gear or Dirty Pair');
});

test('[Pillar 4] Legitimate extras like "Air (TV)" pass', () => {
  const results = [
    makeCandidate('Air (TV)', { id: 'air-tv', year: 2005 }),
    makeCandidate('Air Gear', { id: 'air-gear' }),
  ];

  const best = findBestMatchStrict(results, 'Air', 'AIR', { format: 'TV', totalEpisodes: 13, year: 2005 });
  assert.ok(best);
  assert.equal(best.id, 'air-tv');
});

// ── TEASER & CONCEPT MOVIE GUARD (Rule R8 / R12) ─────────────────────
test('Teasers and concept movies are strictly rejected for main series', () => {
  const results = [
    makeCandidate('To Be Hero X Concept Movie', { id: 'tbhx-teaser' }),
  ];

  const best = findBestMatchStrict(results, 'To Be Hero X', 'Tu Bian Yingxiong X', { format: 'TV', totalEpisodes: 24 });
  assert.equal(best, null);
  assert.equal(isUnwantedTeaser('To Be Hero X Concept Movie', 'To Be Hero X'), true);
  assert.equal(isUnwantedTeaser('Solo Leveling Special Recap', 'Solo Leveling'), true);
});

// ── SUBSERIES & FORMAT PENALTIES ────────────────────────────────────
test('Subseries penalty rejects OVA/Specials from beating TV series', () => {
  const results = [
    makeCandidate('Kaguya-sama: Love is War OVA', { id: 'kaguya-ova' }),
    makeCandidate('Kaguya-sama: Love is War', { id: 'kaguya-tv' }),
  ];

  const meta = { titleEn: 'Kaguya-sama: Love is War', format: 'TV', totalEpisodes: 12 };
  const best = findBestMatchStrict(results, 'Kaguya-sama: Love is War', '', meta);
  assert.ok(best);
  assert.equal(best.id, 'kaguya-tv');
});

// ── MOVIE vs TV DIFFERENTIATION (ID 892) ─────────────────────────────
test('Movie candidate beats TV series candidate for movie query', () => {
  const results = [
    makeCandidate('Dragon Ball', { id: 'db-tv', year: 1986 }),
    makeCandidate('Dragon Ball: Mystical Adventure', { id: 'db-movie3', year: 1988, format: 'MOVIE' }),
  ];

  const meta = {
    titleEn: 'Dragon Ball: Mystical Adventure',
    titleRo: 'Doragon Boru: Makafushigi Dai Bouken',
    format: 'MOVIE',
    totalEpisodes: 1,
    year: 1988,
  };

  const best = findBestMatchStrict(results, 'Dragon Ball: Mystical Adventure', '', meta);
  assert.ok(best);
  assert.equal(best.id, 'db-movie3');
});

// ── REMAKE DISAMBIGUATION (Hunter x Hunter 2011 vs 1999) ─────────────
test('Disambiguates same-named remakes by episode count and year', () => {
  const results = [
    makeCandidate('Hunter x Hunter', { id: 'hxh-1999', subCount: 62, year: 1999 }),
    makeCandidate('Hunter x Hunter', { id: 'hxh-2011', subCount: 148, year: 2011 }),
  ];

  // Requesting 2011 version
  const meta2011 = { titleEn: 'Hunter x Hunter (2011)', totalEpisodes: 148, year: 2011 };
  const best2011 = findBestMatchStrict(results, 'Hunter x Hunter (2011)', 'Hunter x Hunter', meta2011);
  assert.ok(best2011);
  assert.equal(best2011.id, 'hxh-2011');

  // Requesting 1999 version
  const meta1999 = { titleEn: 'Hunter x Hunter', totalEpisodes: 62, year: 1999 };
  const best1999 = findBestMatchStrict(results, 'Hunter x Hunter', 'Hunter x Hunter', meta1999);
  assert.ok(best1999);
  assert.equal(best1999.id, 'hxh-1999');
});

// ── MULTI-COUR & SUBTITLE ARC MATCHING ──────────────────────────────
test('Matches multi-cour series carrying arc subtitles', () => {
  const results = [
    makeCandidate('Solo Leveling Season 2: Arise from the Shadow', { id: 'sl-s2', year: 2025 }),
  ];

  const meta = { titleEn: 'Solo Leveling Season 2', format: 'TV', totalEpisodes: 12, year: 2025 };
  const best = findBestMatchStrict(results, 'Solo Leveling Season 2', '', meta);
  assert.ok(best);
  assert.equal(best.id, 'sl-s2');
});

// ── PILLAR 17: episodesFailValidation ────────────────────────────────
test('[Pillar 17] episodesFailValidation enforces format and count invariants', () => {
  // Movie (1 ep) returned with 24 episodes -> FAIL
  assert.equal(
    episodesFailValidation(new Array(24).fill({}), 1, { format: 'MOVIE' }),
    true
  );

  // TV format returning 50 episodes when only 12 aired -> FAIL
  assert.equal(
    episodesFailValidation(new Array(50).fill({}), 50, { format: 'TV', aired: 12 }),
    true
  );

  // Normal TV anime (12 episodes) -> PASS
  assert.equal(
    episodesFailValidation(new Array(12).fill({}), 12, { format: 'TV', aired: 12 }),
    false
  );

  // SPECIAL Shorts pack (duration 2 min, 12 episodes) -> PASS
  assert.equal(
    episodesFailValidation(new Array(12).fill({}), 12, { format: 'SPECIAL', duration: 2 }),
    false
  );
});
