import test from 'node:test';
import assert from 'node:assert/strict';
import { titlesMatch, isUnwantedTeaser, normalizeTitle, coreTokens } from '../src/utils/string.js';

test('isUnwantedTeaser identifies concept movies, PVs, and trailers', () => {
  assert.equal(isUnwantedTeaser('To Be Hero X Concept Movie', 'To Be Hero X'), true);
  assert.equal(isUnwantedTeaser('Chainsaw Man Teaser PV', 'Chainsaw Man'), true);
  assert.equal(isUnwantedTeaser('Solo Leveling Special Recap', 'Solo Leveling'), true);
  assert.equal(isUnwantedTeaser('To Be Hero X', 'To Be Hero X'), false);

  // If the user actually requested the concept movie or teaser, do not block it
  assert.equal(isUnwantedTeaser('To Be Hero X Concept Movie', 'To Be Hero X Concept Movie'), false);
});

test('titlesMatch enforces strict identity and rejects teasers or unrelated titles', () => {
  // Exact & normalized matches
  assert.equal(titlesMatch('To Be Hero X', 'To Be Hero X'), true);
  assert.equal(titlesMatch('to be hero x', 'TO BE HERO X'), true);

  // Teasers & concept movies must NOT match bare title
  assert.equal(titlesMatch('To Be Hero X Concept Movie', 'To Be Hero X'), false);
  assert.equal(titlesMatch('To Be Hero X Teaser', 'To Be Hero X'), false);

  // Unrelated titles that share partial words must NOT match
  assert.equal(titlesMatch('Losing Money to Be a Tycoon', 'To Be Hero X'), false);
  assert.equal(titlesMatch('To Be Hero', 'To Be Hero X'), false);
  assert.equal(titlesMatch('Hero', 'To Be Hero X'), false);

  // Valid extras like TV or Season
  assert.equal(titlesMatch('Solo Leveling (TV)', 'Solo Leveling'), true);
});
