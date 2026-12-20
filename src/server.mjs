#!/usr/bin/env node
/**
 * Awesome Sources — Standalone Anime Playback Addon & Repository Server
 * ======================================================================
 * Decentralized open playback addon for AnimeSaga & Stremio web players.
 *
 * Implements:
 * - CORS headers on all endpoints
 * - Repository Index (/repo.json, /index.json)
 * - Addon Manifest (/manifest.json)
 * - AnimeSaga Stream Resolver (/stream/:animeId/:episode.json)
 * - Stremio Stream Resolver (/stream/anime/:id.json, /stream/series/:id.json)
 * - Zero adult content; clean error handling and timeout bounding.
 */

import http from 'node:http';
import { ENGINES, resolveAllStreams } from './engines/index.js';
import { startUpdateChecks, updateState } from './utils/update.mjs';
import { handleRelay, relayUrl, relayBudgetLeft, relayUsage } from './utils/relay.mjs';
import { resolveEmbed as resolveMegaplayEmbed, embedIds as megaplayEmbedIds } from './engines/megaplay.js';

// Where the one-click "Add to AnimeSaga" links on the landing page point.
const ANIMESAGA_URL = (process.env.ANIMESAGA_URL || 'https://animesaga.net').replace(/\/+$/, '');

const PORT = parseInt(process.env.PORT || process.argv[2] || '3001', 10);
const HOST = process.env.HOST || '0.0.0.0';

const MEGAPLAY_EMBED = /^https:\/\/megaplay\.buzz\/stream\//i;

/**
 * Streams that only play inside the host's embed get a direct HLS twin through
 * the relay, placed right before the embed, so the app's own player is tried
 * first and the embed stays as the fallback. Megaplay embeds handed out by
 * other engines (HiAnime's servers are Megaplay) are resolved here too.
 */
async function withDirectStreams(streams, baseUrl) {
  const list = Array.isArray(streams) ? streams : [];
  // A shared, hosted copy turns the relay off (AWESOME_SOURCES_RELAY=0): video
  // through one server is that server's bandwidth bill. Embeds still play.
  // Past the day's relay budget (AWESOME_SOURCES_RELAY_DAILY_GB) the same: embeds only until midnight UTC.
  if (process.env.AWESOME_SOURCES_RELAY === '0' || !relayBudgetLeft()) return list.map(({ direct, ...s }) => s); // eslint-disable-line no-unused-vars
  const resolved = await Promise.all(list.map(async (s) => {
    if (s?.direct?.file) return s.direct;
    if (s?.format === 'embed' && MEGAPLAY_EMBED.test(s.url || '')) {
      const r = await resolveMegaplayEmbed(s.url).catch(() => null);
      return r?.file ? { file: r.file, referer: r.embedUrl, tracks: r.tracks || [] } : null;
    }
    return null;
  }));
  const out = [];
  const twins = new Map(); // file → the direct stream made for it
  list.forEach((s, i) => {
    const d = resolved[i];
    const { direct, ...stream } = s || {};
    // The ids the embed's own address carries (/stream/mal/<id>/<ep>/…): the
    // app trusts a stream that names this show and episode over one found by
    // title, so the direct twin must say them too, or the embed outranks it.
    const ids = { ...megaplayIdentity(stream.url), ...pickIds(stream) };
    if (d && twins.has(d.file)) {
      // Same file from another engine (HiAnime's servers are Megaplay's):
      // one twin, carrying whichever ids either embed gave.
      Object.assign(twins.get(d.file), ids);
    } else if (d) {
      const subtitles = (d.tracks || [])
        .filter((t) => t && /^https?:\/\//i.test(t.file || '') && /caption|subtitle/i.test(t.kind || 'captions'))
        .map((t) => ({ url: relayUrl(baseUrl, t.file, d.referer), lang: String(t.label || 'English') }))
        // English (or the track the host marks default) first: players take the first.
        .sort((x, y) => Number(/^english/i.test(y.lang)) - Number(/^english/i.test(x.lang)));
      const twin = {
        ...stream,
        ...ids,
        url: relayUrl(baseUrl, d.file, d.referer),
        format: 'hls',
        title: `${stream.title || stream.sourceLabel || 'Server'} · direct`,
        subtitles,
      };
      twins.set(d.file, twin);
      out.push(twin);
    }
    out.push(stream);
  });
  return out;
}

/**
 * Other engines' Megaplay embeds (HiAnime's servers are Megaplay's
 * `/stream/s-2/<id>` pages) are found by title, so the app cannot tell them
 * from another season's episode. When the Megaplay engine found this episode
 * by MAL/AniList id, an embed that plays the same Megaplay file is that
 * episode too: it gets the same ids, so the app trusts it and can fall back
 * to it. One embed page read per such stream, only when an id-keyed one is
 * there. Internal `megaplayFileId` is removed from what is sent.
 */
export async function confirmSameFile(streams, readIds = megaplayEmbedIds) {
  const list = Array.isArray(streams) ? streams : [];
  const byFile = new Map();
  for (const s of list) {
    const ids = megaplayIdentity(s?.url);
    if (s?.megaplayFileId && ids.episode) byFile.set(String(s.megaplayFileId), ids);
  }
  const strip = ({ megaplayFileId, ...s }) => s; // eslint-disable-line no-unused-vars
  if (!byFile.size) return list.map(strip);
  return Promise.all(list.map(async (s) => {
    const out = strip(s);
    if (s?.format !== 'embed' || !MEGAPLAY_EMBED.test(s.url || '') || megaplayIdentity(s.url).episode) return out;
    const ids = await readIds(s.url).catch(() => null);
    const same = ids?.fileId && byFile.get(String(ids.fileId));
    return same ? { ...out, ...same } : out;
  }));
}

/** { malId | anilistId, episode } from a Megaplay id-keyed embed address, else {}. */
export function megaplayIdentity(url) {
  const m = /^https:\/\/megaplay\.buzz\/stream\/(mal|ani)\/(\d+)\/(\d+)\//i.exec(String(url || ''));
  if (!m) return {};
  return { [m[1].toLowerCase() === 'mal' ? 'malId' : 'anilistId']: Number(m[2]), episode: Number(m[3]) };
}

function pickIds(s) {
  const out = {};
  for (const k of ['anilistId', 'malId', 'episode']) if (s?.[k] != null && s[k] !== '') out[k] = s[k];
  return out;
}

export function createServer() {
  return http.createServer(async (req, res) => {
    // Universal CORS headers for web players
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range, Authorization');
    // A public https page (animesaga.net) asking a server on this computer:
    // Chrome's Private Network Access preflight needs this answer.
    res.setHeader('Access-Control-Allow-Private-Network', 'true');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const hostHeader = req.headers.host || `localhost:${PORT}`;
    const protocol = req.headers['x-forwarded-proto'] || 'http';
    const baseUrl = `${protocol}://${hostHeader}`;
    const parsedUrl = new URL(req.url, baseUrl);
    const pathname = parsedUrl.pathname;

    // ── HLS relay (signed addresses only, see utils/relay.mjs) ──────────────
    if (pathname === '/relay' && process.env.AWESOME_SOURCES_RELAY !== '0') {
      await handleRelay(req, res, parsedUrl, baseUrl);
      return;
    }

    // ── Healthcheck ──────────────────────────────────────────────────────────
    if (pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', ...updateState(), relay: process.env.AWESOME_SOURCES_RELAY === '0' ? 'off' : relayUsage(), engines: ENGINES }, null, 2));
      return;
    }

    // ── Repository Index (One-click multi-addon import) ───────────────────────
    if (pathname === '/repo.json' || pathname === '/index.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          {
            name: 'Awesome Sources',
            version: updateState().version,
            description: 'Decoupled anime stream providers (HiAnime, AllWish, Megaplay, Miruro, AniLibria, AniWorld).',
            addons: [
              {
                id: 'org.awesome-sources.anime',
                name: 'Awesome Sources',
                version: updateState().version,
                description: 'Finds anime episodes on HiAnime, AllWish, Megaplay, Miruro, AniLibria and AniWorld. Sub and dub.',
                manifestUrl: `${baseUrl}/manifest.json`,
              },
            ],
          },
          null,
          2
        )
      );
      return;
    }

    // ── Addon Manifest (AnimeSaga & Stremio Compatible) ───────────────────────
    if (pathname === '/manifest.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          {
            id: 'org.awesome-sources.anime',
            name: 'Awesome Sources',
            version: updateState().version,
            description: 'Finds anime episodes on HiAnime, AllWish, Megaplay, Miruro, AniLibria and AniWorld. Sub and dub.',
            protocol: 'animesaga',
            updateAvailable: updateState().updateAvailable,
            resources: ['stream'],
            idPrefixes: ['anilist:', 'mal:', 'kitsu:'],
          },
          null,
          2
        )
      );
      return;
    }

    // ── Stream Resolver: AnimeSaga Protocol ───────────────────────────────────
    // Path: /stream/:animeId/:episode.json?audio=sub&title=One+Piece&lang=en
    const animeSagaMatch = pathname.match(/^\/stream\/([^/]+)\/(\d+)\.json$/);
    if (animeSagaMatch) {
      const rawAnimeId = decodeURIComponent(animeSagaMatch[1]);
      // `anilist:<id>` / `?anilistId=` mark the id space explicitly, so engines
      // that address content by AniList id never have to guess.
      const animeId = rawAnimeId.replace(/^anilist:/i, '');
      const anilistId =
        parseInt(parsedUrl.searchParams.get('anilistId') || '0', 10) ||
        (/^anilist:/i.test(rawAnimeId) ? parseInt(animeId, 10) || undefined : undefined);
      const episode = parseInt(animeSagaMatch[2], 10);
      const audio = parsedUrl.searchParams.get('audio') || 'sub';
      const title = parsedUrl.searchParams.get('title') || '';
      const romaji = parsedUrl.searchParams.get('romaji') || '';
      const lang = parsedUrl.searchParams.get('lang') || 'en';
      const malId = parseInt(parsedUrl.searchParams.get('malId') || '0', 10) || undefined;
      const year = parseInt(parsedUrl.searchParams.get('year') || '0', 10) || undefined;
      const format = parsedUrl.searchParams.get('format') || undefined;
      const totalEpisodes = parseInt(parsedUrl.searchParams.get('totalEpisodes') || '0', 10) || undefined;
      const aired = parseInt(parsedUrl.searchParams.get('aired') || '0', 10) || undefined;
      const duration = parseInt(parsedUrl.searchParams.get('duration') || '0', 10) || undefined;
      let synonyms = [];
      try {
        const rawSyn = parsedUrl.searchParams.get('synonyms');
        if (rawSyn) synonyms = JSON.parse(rawSyn);
      } catch {}

      const anilistMeta = {
        year,
        format,
        totalEpisodes,
        aired,
        duration,
        synonyms: Array.isArray(synonyms) ? synonyms : [],
      };

      try {
        const streams = await resolveAllStreams({
          title,
          romaji,
          episode,
          audio,
          lang,
          malId,
          anilistId,
          animeId,
          anilistMeta,
        });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ streams: await withDirectStreams(await confirmSameFile(streams), baseUrl) }, null, 2));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message, streams: [] }, null, 2));
      }
      return;
    }

    // ── Stream Resolver: Stremio Protocol ─────────────────────────────────────
    // Path: /stream/anime/:id.json or /stream/series/:id.json
    // Example ID: anilist:21:1 or mal:21:1
    const stremioMatch = pathname.match(/^\/stream\/(?:anime|series)\/([^/]+)\.json$/);
    if (stremioMatch) {
      const rawId = decodeURIComponent(stremioMatch[1]);
      const parts = rawId.split(':');
      const prefix = parts[0];
      const targetId = parts[1];
      const epNum = parseInt(parts[2] || '1', 10);

      try {
        const streams = await resolveAllStreams({
          title: '',
          episode: epNum,
          malId: prefix === 'mal' ? parseInt(targetId, 10) : undefined,
          anilistId: prefix === 'anilist' ? parseInt(targetId, 10) || undefined : undefined,
          animeId: prefix === 'anilist' ? targetId : undefined,
        });
        const confirmed = (await confirmSameFile(streams)).map(({ direct, ...s }) => s); // eslint-disable-line no-unused-vars

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ streams: confirmed }, null, 2));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message, streams: [] }, null, 2));
      }
      return;
    }

    // ── Default Landing & Instructions ────────────────────────────────────────
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <title>Awesome Sources Addon Server</title>
          <style>
            body { font-family: system-ui, -apple-system, sans-serif; max-width: 640px; margin: 40px auto; padding: 24px; line-height: 1.6; color: #1e293b; }
            h2 { color: #0f172a; margin-top: 0; }
            code { background: #f1f5f9; padding: 2px 6px; border-radius: 4px; font-size: 0.9em; }
            pre { background: #0f172a; color: #f8fafc; padding: 16px; border-radius: 8px; overflow-x: auto; }
            .card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin-bottom: 16px; background: #fff; }
            a { color: #2563eb; text-decoration: none; }
            a:hover { text-decoration: underline; }
          </style>
        </head>
        <body>
          <h2>Awesome Sources — Playback Addon Server</h2>
          <p>Decoupled anime stream provider repository and open-standard addon service.</p>

          <div class="card">
            <h3>Player URLs:</h3>
            <ul>
              <li><strong>Repository Index:</strong> <a href="/repo.json"><code>${baseUrl}/repo.json</code></a></li>
              <li><strong>Addon Manifest:</strong> <a href="/manifest.json"><code>${baseUrl}/manifest.json</code></a></li>
              <li><strong>Healthcheck:</strong> <a href="/health"><code>${baseUrl}/health</code></a></li>
            </ul>
          </div>

          <div class="card">
            <h3>One-Click Install Links:</h3>
            <p><a href="${ANIMESAGA_URL}/sources#add-addon=${encodeURIComponent(`${baseUrl}/manifest.json`)}"><strong>Add to AnimeSaga</strong></a> (asks you to confirm)</p>
            <p>Or paste <code>${baseUrl}</code> into AnimeSaga › Sources › Add source.</p>
          </div>
        </body>
      </html>
    `);
  });
}

export function startServer() {
  const server = createServer();
  startUpdateChecks();
  server.listen(PORT, HOST, () => {
    console.log(`\n========================================================`);
    console.log(` Awesome Sources Addon Server running on http://${HOST}:${PORT}`);
    console.log(`========================================================`);
    console.log(`\nRepository Index:   http://localhost:${PORT}/repo.json`);
    console.log(`Addon Manifest:     http://localhost:${PORT}/manifest.json`);
    console.log(`Health Status:      http://localhost:${PORT}/health`);
    console.log(`\nAdd it to AnimeSaga (once):`);
    console.log(`${ANIMESAGA_URL}/sources#add-addon=http://localhost:${PORT}/manifest.json`);
    console.log(`\nKeep this window open while you watch. Press Ctrl+C to stop.\n`);
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use: Awesome Sources may already be running. Start another copy with PORT=3002.`);
      process.exit(1);
    }
    throw err;
  });
  return server;
}

// Start standalone server when executed directly (node src/server.mjs)
if (process.argv[1] && process.argv[1].endsWith('server.mjs')) startServer();
