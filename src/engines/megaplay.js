/**
 * Megaplay Engine
 * ===============
 * The player KotoPlay (and the Anikoto / AnimeKai / AnimeSuge network) embeds.
 *
 * Megaplay addresses content by numeric ids and has no title search at all, so
 * an OVA, movie, special or a later season can never leak in through a fuzzy
 * title match. Three routes exist, all keyed by id:
 *
 *   /stream/mal/<malId>/<ep>/<sub|dub>        MAL id
 *   /stream/ani/<anilistId>/<ep>/<sub|dub>    AniList id
 *   /stream/s-2/<s_id>/<sub|dub>              Megaplay's own file id
 *
 * The three agree: for Black Clover, mal/34572/1, ani/97940/1 and s-2/27377 all
 * answer with the same file (103594).
 *
 * The embed page then carries the real file id (`data-id`) and
 * `/stream/getSources` answers with an AES-encrypted `enc` blob that decrypts
 * to the HLS playlist. An error page, or an answer without a file, means
 * Megaplay does not hold this episode, so the engine returns nothing rather
 * than a broken player. getSources failing (it sometimes answers 403) is not
 * such a sign: the embed is kept, without its direct file.
 *
 * The CDN (fetch1.nexabloom.top) answers 403 unless the Referer is a
 * megaplay.buzz origin, so a browser on another site cannot use the raw HLS.
 * Each stream therefore carries `direct` (file, referer, tracks): the server
 * turns it into an HLS stream through its own relay (src/utils/relay.mjs) so
 * the app's player can play it, and keeps the embed as the fallback.
 */

import { createDecipheriv } from 'node:crypto';
import { fetchHtml, fetchJson } from '../utils/http.js';

const MEGAPLAY_BASE = 'https://megaplay.buzz';

/** AES-CBC key/IV that Megaplay's own player (lib/newclient.min.js) uses for `enc`. */
const TRUST_AES_KEY = 'i?LMTAx0Q6,:}50U';
const TRUST_AES_IV = "W0;27ToaUpl_P%'c";

export const ENGINE_INFO = {
  id: 'megaplay',
  name: 'Megaplay',
  lang: 'en',
  audio: 'sub',
  description: 'English subbed and dubbed episodes via Megaplay (id-keyed, no title matching).',
};

/**
 * Zero-pads a string to a fixed buffer length, the way Megaplay's player builds
 * its key and IV (TextEncoder bytes copied into a fixed Uint8Array).
 *
 * @param {string} value
 * @param {number} length
 * @returns {Buffer}
 */
function padBytes(value, length) {
  const buf = Buffer.alloc(length);
  buf.write(String(value).slice(0, length));
  return buf;
}

/**
 * Decrypts Megaplay's `enc` field into the sources object.
 * The player wraps the JSON in AES-CBC and encodes it base64url.
 *
 * @param {string} enc
 * @returns {{ file?: string } | null}
 */
export function decryptSources(enc) {
  if (!enc || typeof enc !== 'string') return null;
  try {
    const b64 = enc.replace(/-/g, '+').replace(/_/g, '/');
    const decipher = createDecipheriv(
      'aes-256-cbc',
      padBytes(TRUST_AES_KEY, 32),
      padBytes(TRUST_AES_IV, 16)
    );
    const json = Buffer.concat([decipher.update(Buffer.from(b64, 'base64')), decipher.final()]).toString(
      'utf8'
    );
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * True when Megaplay answered with its "file is gone" page instead of a player
 * (it serves those with HTTP 200, so the body is the only signal).
 *
 * @param {string} html
 * @returns {boolean}
 */
export function isErrorPage(html) {
  const head = String(html || '').slice(0, 4000);
  return !head.includes('megaplay-player') || /we're sorry|error code:/i.test(head);
}

/**
 * Reads the ids Megaplay prints on its player page.
 *
 * @param {string} html
 * @returns {{ fileId: string, realId: string, mediaId: string } | null}
 */
export function parseEmbedPage(html) {
  if (!html || isErrorPage(html)) return null;
  const pick = (name) => (String(html).match(new RegExp(`data-${name}="([^"]*)"`)) || [])[1] || '';
  const fileId = pick('id');
  if (!fileId || !/^\d+$/.test(fileId)) return null;
  return { fileId, realId: pick('realid'), mediaId: pick('mediaid') };
}

/**
 * Builds the id-keyed embed URLs to try, in order. MAL first: the caller states
 * it is a MAL id, while `animeId` is only assumed to be an AniList id when no
 * MAL id came along (the app's own URL convention).
 *
 * @param {{ malId?: number, anilistId?: number, episode?: number, audio?: 'sub' | 'dub' }} params
 * @returns {string[]}
 */
export function embedUrlCandidates({ malId, anilistId, episode = 1, audio = 'sub' } = {}) {
  const ep = Number(episode);
  if (!Number.isFinite(ep) || ep <= 0) return [];
  const type = audio === 'dub' ? 'dub' : 'sub';

  const urls = [];
  const mal = Number(malId);
  const ani = Number(anilistId);

  if (Number.isFinite(mal) && mal > 0) urls.push(`${MEGAPLAY_BASE}/stream/mal/${mal}/${ep}/${type}`);
  if (Number.isFinite(ani) && ani > 0) urls.push(`${MEGAPLAY_BASE}/stream/ani/${ani}/${ep}/${type}`);

  return urls;
}

/**
 * Asks Megaplay for the sources of one file id. A file that exists answers with
 * an encrypted `enc` blob that holds it.
 *
 * @param {string} fileId
 * @param {string} referer
 * @returns {Promise<{ file: string | null, tracks: Array<any> } | null>}
 *   `file: null` = answered without a file (not there); null = no answer.
 */
export async function getSources(fileId, referer) {
  if (!fileId) return null;
  // Megaplay's Cloudflare answers this endpoint with an occasional 403; one
  // more try (as its own player's XHR) usually gets through.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const data = await fetchJson(
        `${MEGAPLAY_BASE}/stream/getSources?id=${encodeURIComponent(fileId)}&platform=OTHER&st=other`,
        {
          headers: { 'X-Requested-With': 'XMLHttpRequest', ...(referer ? { Referer: referer } : {}) },
          timeoutMs: 8000,
        }
      );
      const decoded = decryptSources(data?.enc);
      // Answered, but no file: Megaplay does not hold it.
      if (!decoded?.file) return { file: null, tracks: [] };
      return { file: decoded.file, tracks: Array.isArray(data?.tracks) ? data.tracks : [] };
    } catch {
      // try again once
    }
  }
  return null;
}

/**
 * Reads one embed page: the file id Megaplay holds at this address, or null
 * for its error page (a missing episode).
 *
 * @param {string} embedUrl
 * @returns {Promise<{ fileId: string, realId: string, mediaId: string } | null>}
 */
export async function embedIds(embedUrl) {
  if (!embedUrl) return null;
  try {
    const html = await fetchHtml(embedUrl, { headers: { Referer: `${MEGAPLAY_BASE}/` }, timeoutMs: 8000 });
    return parseEmbedPage(html);
  } catch {
    return null;
  }
}

/**
 * Resolves one embed URL. The player page with a file id is the proof that
 * Megaplay holds the episode (a missing one gets the error page). The HLS
 * file behind it (`file`, for the relay) is read too, but its endpoint
 * sometimes answers 403: then `file` is null and the embed still plays, so it
 * is still returned. Dropping it there left a show with other seasons with
 * only title-matched servers ("found by name only", Gintama.: Silver Soul Arc
 * episode 2).
 *
 * @param {string} embedUrl
 * @returns {Promise<{ embedUrl: string, fileId: string, file: string | null, tracks: Array<any> } | null>}
 */
export async function resolveEmbed(embedUrl) {
  const ids = await embedIds(embedUrl);
  if (!ids) return null;
  const sources = await getSources(ids.fileId, embedUrl);
  if (sources && !sources.file) return null;
  return { embedUrl, fileId: ids.fileId, file: sources?.file || null, tracks: sources?.tracks || [] };
}

/**
 * Resolves streams for a MAL or AniList id. Without an id there is nothing to
 * do: Megaplay has no search endpoint, and guessing from a title is exactly the
 * mismatch this engine exists to avoid.
 *
 * @param {{
 *   title?: string,
 *   romaji?: string,
 *   episode?: number,
 *   audio?: 'sub' | 'dub',
 *   malId?: number,
 *   anilistId?: number,
 *   anilistMeta?: Record<string, any>,
 * }} params
 * @returns {Promise<Array<any>>}
 */
export async function resolveStreams({
  episode = 1,
  audio = 'sub',
  malId,
  anilistId,
  anilistMeta = {},
}) {
  const epNum = Number(episode) || 1;

  const expected = Number(anilistMeta?.totalEpisodes);
  if (Number.isFinite(expected) && expected > 0 && epNum > expected) return [];

  const urls = embedUrlCandidates({ malId, anilistId, episode: epNum, audio });
  if (!urls.length) return [];

  for (const url of urls) {
    const resolved = await resolveEmbed(url);
    if (!resolved) continue;

    return [
      {
        url: resolved.embedUrl,
        title: `Megaplay · HD (${audio === 'dub' ? 'DUB' : 'SUB'})`,
        quality: 'HD',
        audio: audio === 'dub' ? 'dub' : 'sub',
        format: 'embed',
        sourceLabel: 'Megaplay',
        // Internal: lets the server confirm other engines' Megaplay embeds of
        // the same file (server.mjs confirmSameFile); never sent to the app.
        megaplayFileId: resolved.fileId,
        ...(resolved.file
          ? { direct: { file: resolved.file, referer: resolved.embedUrl, tracks: resolved.tracks || [] } }
          : {}),
      },
    ];
  }

  return [];
}
