/**
 * HLS relay
 * =========
 * Some CDNs only answer when the request says it comes from their own player
 * (Megaplay's answers 403 unless the Referer is a megaplay.buzz page). A
 * browser on another site cannot send that header, so those episodes could
 * only play inside the host's embed. This relay, running on the viewer's own
 * Awesome Sources server, fetches the playlist and its segments with the
 * right Referer and hands them to the player with CORS, so the episode plays
 * in the app's own player instead.
 *
 * It is not an open proxy: every relay URL carries an HMAC made with a secret
 * of this server (RELAY_SECRET, or a random one per start), and only URLs
 * this server handed out (and the playlist entries under them) are served.
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { DEFAULT_USER_AGENT } from './http.js';

const SECRET = process.env.RELAY_SECRET || randomBytes(32).toString('hex');
const TIMEOUT_MS = 20_000;
const PLAYLIST_TYPES = /mpegurl|m3u8/i;

function sign(url, referer) {
  return createHmac('sha256', SECRET).update(`${url}\n${referer}`).digest('base64url').slice(0, 27);
}

function sameSig(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The relay address for one upstream URL. */
export function relayUrl(baseUrl, url, referer) {
  const q = new URLSearchParams({ u: url, r: referer, s: sign(url, referer) });
  return `${baseUrl.replace(/\/+$/, '')}/relay?${q}`;
}

/** Points every URI in a playlist (lines and URI="…" attributes) at the relay. */
export function rewritePlaylist(text, playlistUrl, baseUrl, referer) {
  const abs = (u) => {
    try { return new URL(u, playlistUrl).href; } catch { return null; }
  };
  return String(text)
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (m, u) => {
          const a = abs(u);
          return a ? `URI="${relayUrl(baseUrl, a, referer)}"` : m;
        });
      }
      const a = abs(t);
      return a ? relayUrl(baseUrl, a, referer) : line;
    })
    .join('\n');
}

/**
 * Serves GET /relay?u=&r=&s=. Returns true when it handled the request.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {URL} parsedUrl
 * @param {string} baseUrl
 */
export async function handleRelay(req, res, parsedUrl, baseUrl) {
  const url = parsedUrl.searchParams.get('u') || '';
  const referer = parsedUrl.searchParams.get('r') || '';
  const sig = parsedUrl.searchParams.get('s') || '';
  if (!/^https?:\/\//i.test(url) || !/^https?:\/\//i.test(referer) || !sameSig(sig, sign(url, referer))) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Not a relay address from this server.');
    return true;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end();
    return true;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  req.on('close', () => controller.abort());
  let origin = '';
  try { origin = new URL(referer).origin; } catch { /* checked above */ }
  const headers = {
    'User-Agent': DEFAULT_USER_AGENT,
    Accept: '*/*',
    // CDNs check the player's site, not the page: send its root (Megaplay's
    // answers 403 to the full embed address).
    Referer: origin ? `${origin}/` : referer,
    Origin: origin,
  };
  if (req.headers.range) headers.Range = req.headers.range;

  try {
    const upstream = await fetch(url, { headers, signal: controller.signal, redirect: 'follow' });
    const type = upstream.headers.get('content-type') || '';
    const isPlaylist = PLAYLIST_TYPES.test(type) || /\.m3u8(\?|$)/i.test(new URL(upstream.url || url).pathname);
    if (!upstream.ok && upstream.status !== 206) {
      res.writeHead(upstream.status === 404 ? 404 : 502, { 'Content-Type': 'text/plain' });
      res.end(`Upstream answered ${upstream.status}.`);
      return true;
    }
    if (isPlaylist) {
      const text = await upstream.text();
      const body = rewritePlaylist(text, upstream.url || url, baseUrl, referer);
      res.writeHead(200, {
        'Content-Type': 'application/vnd.apple.mpegurl',
        'Cache-Control': 'no-store',
      });
      res.end(req.method === 'HEAD' ? undefined : body);
      return true;
    }
    const out = { 'Cache-Control': 'public, max-age=3600' };
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const v = upstream.headers.get(h);
      if (v) out[h] = v;
    }
    res.writeHead(upstream.status, out);
    if (req.method === 'HEAD' || !upstream.body) { res.end(); return true; }
    const reader = upstream.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(value)) await new Promise((r) => res.once('drain', r));
    }
    res.end();
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(controller.signal.aborted ? 504 : 502, { 'Content-Type': 'text/plain' });
      res.end('Relay failed.');
    } else {
      res.destroy(err);
    }
  } finally {
    clearTimeout(timer);
  }
  return true;
}
