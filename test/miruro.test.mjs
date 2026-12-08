import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import {
  ENGINE_INFO,
  KEPT_PROVIDERS,
  decodePayload,
  extractStreams,
  miruroHeaders,
  normalizeMiruroId,
  pickTrack,
  resolveStreams,
} from '../src/engines/miruro.js';

const XOR_KEY = Buffer.from('miruro/catalog', 'utf8');

/** Miruro's encoder: JSON → gzip → XOR. The inverse of `decodePayload`. */
function encodePayload(value) {
  const bytes = gzipSync(Buffer.from(JSON.stringify(value), 'utf8'));
  for (let i = 0; i < bytes.length; i++) bytes[i] ^= XOR_KEY[i % XOR_KEY.length];
  return bytes;
}

// Attacks on Titan ep 1, trimmed from a real decoded `/play` payload.
const PAYLOAD = {
  episode_number: 1,
  requested_track: 'ssub',
  tracks: [
    {
      track: 'ssub',
      providers: [
        {
          provider: 'kickassanime',
          servers: [
            {
              server: 'Vid',
              headers: { Referer: 'https://krussdomi.com/' },
              streams: [
                {
                  url: 'https://hls.krussdomi.com/manifest/664dfa1bb97399e0e13aa5cf/master.m3u8',
                  format: 'hls',
                },
              ],
              embed: { url: 'https://krussdomi.com/cat-player/play/664dfa1bb97399e0e13aa5cf' },
            },
            { server: 'Bird', embed: { url: 'https://krussdomi.com/cat-player/play/664dfa1bb97399e0e13aa5cf?dash=1' } },
          ],
        },
        {
          provider: 'anikoto',
          servers: [
            {
              server: 'Vidstream-1',
              headers: { Referer: 'https://megaplay.buzz/' },
              streams: [
                {
                  url: 'https://fetch1.nexabloom.top/anime/7f6ffaa6bb0b408017b62254211691b5/4c98bd2b033b2a58a229617d66fc5ede/master.m3u8',
                  format: 'hls',
                },
              ],
              embed: { url: 'https://megaplay.buzz/videojs/stream' },
            },
          ],
        },
        {
          provider: 'icarus',
          servers: [
            {
              server: 'icarus-3-1',
              headers: { Referer: 'https://ultracloud.cc/' },
              streams: [{ url: 'https://raven.leafshoreriver.top/m/AZL9l0hZ.m3u8', format: 'hls' }],
            },
            {
              server: 'vault-7-direct-3',
              headers: { Referer: 'https://ultracloud.cc/' },
              streams: [{ url: 'https://vault-7.keeply.top/m/AW5JBn7G.m3u8', format: 'hls' }],
            },
            {
              server: 'duplicate',
              streams: [{ url: 'https://vault-7.keeply.top/m/AW5JBn7G.m3u8', format: 'hls' }],
            },
          ],
        },
      ],
    },
    {
      track: 'sub',
      providers: [
        {
          provider: 'aniwaves',
          servers: [{ server: 'Vidplay', embed: { url: 'https://play.vhscdn.to/embed-1/03858' } }],
        },
      ],
    },
    {
      track: 'dub',
      providers: [
        {
          provider: 'kickassanime',
          servers: [{ server: 'Vid', streams: [], embed: { url: 'https://krussdomi.com/cat-player/play/dub' } }],
        },
      ],
    },
  ],
};

test('miruro engine exposes valid registry metadata', () => {
  assert.equal(ENGINE_INFO.id, 'miruro');
  assert.equal(ENGINE_INFO.lang, 'en');
  assert.ok(ENGINE_INFO.name);
  assert.ok(ENGINE_INFO.description);
});

test('decodePayload reverses the gzip + XOR encoding', () => {
  const decoded = decodePayload(encodePayload(PAYLOAD));
  assert.equal(decoded.episode_number, 1);
  assert.equal(decoded.tracks.length, 3);
  assert.equal(decoded.tracks[0].providers[0].provider, 'kickassanime');
});

test('decodePayload returns null for anything it cannot unwrap', () => {
  assert.equal(decodePayload(null), null);
  assert.equal(decodePayload(Buffer.from('<!DOCTYPE html>')), null);
  assert.equal(decodePayload(encodePayload({ a: 1 }).subarray(0, 8)), null);
});

test('miruroHeaders always carries the header Cloudflare actually checks', () => {
  const headers = miruroHeaders('https://www.miruro.cx/watch/x/x?ep=1');
  assert.equal(headers['sec-fetch-site'], 'same-origin');
  assert.equal(headers.Referer, 'https://www.miruro.cx/watch/x/x?ep=1');
  assert.match(headers['User-Agent'], /Mozilla\/5\.0/);
});

test('normalizeMiruroId accepts only Miruro-shaped ids', () => {
  assert.equal(normalizeMiruroId('7oSZWutNHE2AGglkr7YdMEgEAPg9ZKjy'), '7oSZWutNHE2AGglkr7YdMEgEAPg9ZKjy');
  assert.equal(normalizeMiruroId('miruro:7oSZWutNHE2AGglkr7YdMEgEAPg9ZKjy'), '7oSZWutNHE2AGglkr7YdMEgEAPg9ZKjy');
  assert.equal(normalizeMiruroId(16498), null);
  assert.equal(normalizeMiruroId('16498'), null);
  assert.equal(normalizeMiruroId(''), null);
  assert.equal(normalizeMiruroId(undefined), null);
});

test('pickTrack prefers softsubs, falls back to hardsubs, and never crosses audio', () => {
  assert.equal(pickTrack(PAYLOAD, 'sub')?.track, 'ssub');
  assert.equal(pickTrack(PAYLOAD, 'dub')?.track, 'dub');
  assert.equal(pickTrack({ tracks: [{ track: 'sub', providers: [{ provider: 'aniwaves' }] }] }, 'sub')?.track, 'sub');
  assert.equal(pickTrack({ tracks: [] }, 'sub'), null);
  assert.equal(pickTrack({}, 'dub'), null);
});

test('extractStreams keeps KickAssAnime and Icarus and drops the Megaplay duplicate', () => {
  const streams = extractStreams(PAYLOAD, { audio: 'sub' });

  assert.ok(streams.length >= 2);
  assert.deepEqual([...new Set(streams.map((s) => s.sourceLabel))].sort(), ['Icarus', 'KickAssAnime']);
  assert.equal(streams.some((s) => /anikoto|megaplay|nexabloom/i.test(s.url)), false);
  assert.equal(streams.some((s) => /aniwaves|vhscdn/i.test(s.url)), false);

  const kaa = streams.find((s) => s.sourceLabel === 'KickAssAnime');
  assert.equal(kaa.format, 'embed');
  assert.match(kaa.url, /^https:\/\/krussdomi\.com\/cat-player\//);
  assert.equal(kaa.audio, 'sub');
});

test('extractStreams emits each Icarus mirror once, as playable HLS', () => {
  const streams = extractStreams(PAYLOAD, { audio: 'sub' }).filter((s) => s.sourceLabel === 'Icarus');
  assert.equal(streams.length, 2);
  assert.equal(new Set(streams.map((s) => s.url)).size, 2);
  assert.ok(streams.every((s) => s.format === 'hls' && /\.m3u8$/.test(s.url)));
});

test('extractStreams follows the requested audio track', () => {
  const streams = extractStreams(PAYLOAD, { audio: 'dub' });
  assert.equal(streams.length, 1);
  assert.equal(streams[0].audio, 'dub');
  assert.match(streams[0].title, /DUB/);
});

test('resolveStreams refuses an AniList id: Miruro cannot map it to its own', async () => {
  assert.deepEqual(await resolveStreams({ anilistId: 16498, episode: 1 }), []);
  assert.deepEqual(await resolveStreams({ animeId: 16498, episode: 1 }), []);
  assert.deepEqual(await resolveStreams({ episode: 1 }), []);
});

test('resolveStreams refuses an episode beyond the known total', async () => {
  const streams = await resolveStreams({
    animeId: '7oSZWutNHE2AGglkr7YdMEgEAPg9ZKjy',
    episode: 99,
    anilistMeta: { totalEpisodes: 25 },
  });
  assert.deepEqual(streams, []);
});

test('kept providers stay a deliberate allowlist', () => {
  assert.deepEqual(KEPT_PROVIDERS, ['kickassanime', 'icarus']);
  assert.equal(KEPT_PROVIDERS.includes('anikoto'), false);
});
