/**
 * Miruro Engine
 * =============
 * Miruro is not a source: it is an aggregator that exposes its own provider
 * table. `/api/v1/anime/<id>/episodes/<n>/play` answers with every provider,
 * every server, and every direct HLS URL or embed for every track in one
 * response, so one call replaces a search + embed + decrypt chain.
 *
 * Wire format: `application/octet-stream`, base64-free — the body is the JSON
 * gzipped and XOR'd with the repeating key `miruro/catalog` (found in Miruro's
 * own bundle, function `Jt`). `decodePayload` is that inverse.
 *
 * The API sits behind Cloudflare, and the challenge turns on a single header:
 * a request without `sec-fetch-site: same-origin` gets a 403 HTML page even
 * with a browser User-Agent and a matching Referer. Every header below is
 * replayed from a request that answered 200.
 *
 * Provider policy (measured, not assumed):
 *
 *   kickassanime  keep   direct HLS on hls.krussdomi.com, but 403 without
 *                        `Referer: https://krussdomi.com/`, which a browser
 *                        cannot send for a <video> it does not own — so the
 *                        player page is what gets emitted, not the m3u8.
 *   icarus        keep   direct HLS; the CDN requires an `Origin` header and
 *                        allowlists it (localhost passes, google.com 403s).
 *                        A cross-origin hls.js request does send Origin, so
 *                        these are emitted as playable HLS.
 *   anikoto       DROP   this is the Megaplay network — AoT ep1 resolves to the
 *                        same file (36088) the `megaplay` engine already
 *                        serves, so keeping it would only duplicate a source.
 *   aniwaves      DROP   embed-only in practice; the one direct URL comes back
 *                        malformed (`…?t.m3u8&v.m3u8`).
 *   animepahe / allmanga / animegg / nun / bun / cog / kwik
 *                 DROP   0 servers across four sampled titles; the last four
 *                        are embed-only children of providers above.
 *
 * Identity: Miruro addresses content by its own opaque 32-char id, which is
 * what this engine takes. An AniList id cannot be mapped to it yet — see
 * `resolveStreams`.
 */

import { gunzipSync } from 'node:zlib';

const MIRURO_BASE = 'https://www.miruro.cx';

/** Repeating XOR key for every `/api/v1` payload. */
const XOR_KEY = Buffer.from('miruro/catalog', 'utf8');

/** Miruro's own ids are 24 random bytes in base64url, i.e. always 32 chars. */
const MIRURO_ID_RE = /^[A-Za-z0-9_-]{32}$/;

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** How many Icarus mirrors to offer. They are the same file on different hosts. */
const MAX_ICARUS_MIRRORS = 4;

/** Providers this engine keeps. Everything else Miruro lists is dropped. */
export const KEPT_PROVIDERS = ['kickassanime', 'icarus'];

export const ENGINE_INFO = {
  id: 'miruro',
  name: 'Miruro (KickAssAnime · Icarus)',
  lang: 'en',
  audio: 'sub',
  description:
    'English subbed and dubbed episodes via Miruro’s provider API (KickAssAnime, Icarus), keyed by Miruro id.',
};

/**
 * Headers Miruro's API accepts. `sec-fetch-site` is the load-bearing one:
 * without it Cloudflare answers 403 regardless of User-Agent or Referer.
 *
 * @param {string} [referer]
 * @returns {Record<string, string>}
 */
export function miruroHeaders(referer = `${MIRURO_BASE}/`) {
  return {
    'User-Agent': USER_AGENT,
    Accept: '*/*',
    'Accept-Language': 'en-US,en;q=0.9',
    Referer: referer,
    'X-Requested-With': 'XMLHttpRequest',
    'sec-fetch-site': 'same-origin',
  };
}

/**
 * Reverses Miruro's payload encoding: XOR every byte with the repeating key,
 * then gunzip the result into JSON.
 *
 * @param {ArrayBuffer | Uint8Array | Buffer} input
 * @returns {any | null}
 */
export function decodePayload(input) {
  if (!input) return null;
  try {
    const bytes = Buffer.from(input instanceof ArrayBuffer ? new Uint8Array(input) : input);
    for (let i = 0; i < bytes.length; i++) bytes[i] ^= XOR_KEY[i % XOR_KEY.length];
    return JSON.parse(gunzipSync(bytes).toString('utf8'));
  } catch {
    return null;
  }
}

/**
 * Accepts a Miruro id, tolerating a `miruro:` prefix and rejecting anything
 * that cannot be one (a MAL/AniList number, an empty string).
 *
 * @param {unknown} value
 * @returns {string | null}
 */
export function normalizeMiruroId(value) {
  if (value === undefined || value === null) return null;
  const raw = String(value).trim().replace(/^miruro:/i, '');
  return MIRURO_ID_RE.test(raw) ? raw : null;
}

/**
 * Fetches and decodes one episode's play payload. Cloudflare intermittently
 * answers 403 on a header set that works moments later, so one retry is part of
 * the contract rather than an optimisation.
 *
 * @param {string} animeId
 * @param {number} episode
 * @param {{ attempts?: number }} [options]
 * @returns {Promise<any | null>}
 */
export async function getPlayPayload(animeId, episode, { attempts = 2 } = {}) {
  const id = normalizeMiruroId(animeId);
  const ep = Number(episode);
  if (!id || !Number.isFinite(ep) || ep <= 0) return null;

  const url = `${MIRURO_BASE}/api/v1/anime/${id}/episodes/${ep}/play`;
  const headers = miruroHeaders(`${MIRURO_BASE}/watch/${id}/x?ep=${ep}`);

  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const payload = decodePayload(await res.arrayBuffer());
      if (payload) return payload;
    } catch {
      // fall through to the next attempt
    }
  }

  return null;
}

/**
 * Picks the track to read for a requested audio mode.
 *
 * Miruro's tracks are `ssub` (softsubs), `sub` (hardsubs) and `dub`, and they
 * do not all carry the same providers: for Attack on Titan ep 1 `ssub` and
 * `dub` both carry KickAssAnime while `sub` does not. Japanese audio with
 * subtitles is what "sub" means to a viewer, so `ssub` wins and `sub` is only
 * the fallback.
 *
 * @param {any} payload
 * @param {'sub' | 'dub'} audio
 * @returns {any | null}
 */
export function pickTrack(payload, audio = 'sub') {
  const tracks = Array.isArray(payload?.tracks) ? payload.tracks : [];
  const wanted = audio === 'dub' ? ['dub'] : ['ssub', 'sub'];

  for (const name of wanted) {
    const track = tracks.find((t) => t?.track === name && Array.isArray(t?.providers) && t.providers.length);
    if (track) return track;
  }

  return null;
}

/**
 * Turns one play payload into stream entries for the kept providers.
 *
 * @param {any} payload
 * @param {{ audio?: 'sub' | 'dub' }} [options]
 * @returns {Array<any>}
 */
export function extractStreams(payload, { audio = 'sub' } = {}) {
  const track = pickTrack(payload, audio);
  if (!track) return [];

  const mode = audio === 'dub' ? 'dub' : 'sub';
  const label = mode === 'dub' ? 'DUB' : 'SUB';
  const streams = [];

  // kickassanime: the player page. Its m3u8 is 403 without a Referer the
  // browser cannot forge, so the embed is the only honest thing to emit.
  const kaa = track.providers.find((p) => p?.provider === 'kickassanime');
  for (const server of kaa?.servers || []) {
    const embed = server?.embed?.url;
    if (!embed) continue;
    streams.push({
      url: embed,
      title: `Miruro · KickAssAnime (${label})`,
      quality: 'HD',
      audio: mode,
      format: 'embed',
      sourceLabel: 'KickAssAnime',
    });
    break;
  }

  // icarus: direct HLS. Mirrors are the same file on different hosts, so each
  // distinct URL becomes one entry, capped.
  const icarus = track.providers.find((p) => p?.provider === 'icarus');
  const seen = new Set();
  let mirror = 0;
  for (const server of icarus?.servers || []) {
    const url = server?.streams?.[0]?.url;
    if (!url || seen.has(url)) continue;
    seen.add(url);
    mirror += 1;
    if (mirror > MAX_ICARUS_MIRRORS) break;
    streams.push({
      url,
      title: `Miruro · Icarus mirror ${mirror} (${label})`,
      quality: 'HD',
      audio: mode,
      format: 'hls',
      sourceLabel: 'Icarus',
    });
  }

  return streams;
}

/**
 * Resolves streams for a Miruro id.
 *
 * `anilistId` is accepted but deliberately unused: Miruro's API answers only
 * its own 32-char ids (`/api/v1/anime/16498/…` is a 404), its catalogue
 * endpoint rejects every documented query shape, and `/api/v1/identities` only
 * maps Miruro id → external ids, never back. Until a forward mapping exists,
 * a caller with nothing but an AniList id gets an empty list rather than a
 * guessed title match — the same discipline `megaplay` applies without a MAL id.
 *
 * @param {{
 *   episode?: number,
 *   audio?: 'sub' | 'dub',
 *   animeId?: string | number,
 *   anilistId?: number,
 *   anilistMeta?: Record<string, any>,
 * }} params
 * @returns {Promise<Array<any>>}
 */
export async function resolveStreams({
  episode = 1,
  audio = 'sub',
  animeId,
  anilistId,
  anilistMeta = {},
}) {
  const epNum = Number(episode) || 1;

  const expected = Number(anilistMeta?.totalEpisodes);
  if (Number.isFinite(expected) && expected > 0 && epNum > expected) return [];

  const id = normalizeMiruroId(anilistMeta?.miruroId) || normalizeMiruroId(animeId);
  if (!id) return [];

  const payload = await getPlayPayload(id, epNum);
  if (!payload) return [];

  return extractStreams(payload, { audio });
}
