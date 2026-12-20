import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENGINE_INFO,
  decryptSources,
  embedUrlCandidates,
  isErrorPage,
  parseEmbedPage,
  resolveStreams,
} from '../src/engines/megaplay.js';

// Real /stream/getSources payload for Megaplay file 36088 (MAL 16498, episode 1).
const REAL_ENC =
  'wdeBruh3qqn_i5wUNnyaPeszCWOSwpWUeahtm-fVxGbzVhvuet6DW30Y6yE0K319Yu931P7AnLFb901IUb2hVoLC3yu6oH6Rfy6Z7TlyonNvX815j_RGUrmYBCg9VTjI1dlqkKpfcIBh0qGZn7TVbu6Hg0WqDYG_vNouAfiNWqQ';

const PLAYER_HTML = `<!DOCTYPE html><html><head><title>File 36088 - MegaPlay</title></head>
<body><div id="megaplay-player" data-domain="megaplay.buzz" data-id="36088" data-realid="3303"
data-mediaid="1763" data-fileversion="0"></div></body></html>`;

const ERROR_HTML = `<!DOCTYPE html><html><head><title>Error - MegaPlay</title></head>
<body><h1>We're Sorry!</h1><div class="error-code">Error Code: <span>410</span></div></body></html>`;

test('megaplay engine exposes valid registry metadata', () => {
  assert.equal(ENGINE_INFO.id, 'megaplay');
  assert.equal(ENGINE_INFO.lang, 'en');
  assert.ok(ENGINE_INFO.name);
  assert.ok(ENGINE_INFO.description);
});

test('decryptSources unwraps the AES-CBC enc blob into the HLS playlist', () => {
  const decoded = decryptSources(REAL_ENC);
  assert.ok(decoded, 'expected a decrypted object');
  assert.equal(
    decoded.file,
    'https://fetch1.nexabloom.top/anime/7f6ffaa6bb0b408017b62254211691b5/4c98bd2b033b2a58a229617d66fc5ede/master.m3u8'
  );
});

test('decryptSources returns null for missing or unusable payloads', () => {
  assert.equal(decryptSources(''), null);
  assert.equal(decryptSources(undefined), null);
  assert.equal(decryptSources('not-a-real-blob'), null);
});

test('parseEmbedPage reads the file ids Megaplay prints on its player page', () => {
  const ids = parseEmbedPage(PLAYER_HTML);
  assert.deepEqual(ids, { fileId: '36088', realId: '3303', mediaId: '1763' });
});

test('parseEmbedPage rejects the HTTP-200 error page Megaplay serves for missing files', () => {
  assert.equal(isErrorPage(ERROR_HTML), true);
  assert.equal(parseEmbedPage(ERROR_HTML), null);
  assert.equal(parseEmbedPage(''), null);
  assert.equal(parseEmbedPage('<div id="megaplay-player"></div>'), null);
});

test('resolveStreams needs a MAL id: Megaplay has no title search to guess from', async () => {
  assert.deepEqual(await resolveStreams({ title: 'Attack on Titan', episode: 1 }), []);
  assert.deepEqual(await resolveStreams({ romaji: 'Shingeki no Kyojin', episode: 1 }), []);
  assert.deepEqual(await resolveStreams({ malId: 0, episode: 1 }), []);
});

test('embedUrlCandidates uses the exact-id routes, MAL first', () => {
  assert.deepEqual(embedUrlCandidates({ malId: 34572, episode: 1, audio: 'sub' }), [
    'https://megaplay.buzz/stream/mal/34572/1/sub',
  ]);
  assert.deepEqual(embedUrlCandidates({ anilistId: 97940, episode: 3, audio: 'dub' }), [
    'https://megaplay.buzz/stream/ani/97940/3/dub',
  ]);
  assert.deepEqual(embedUrlCandidates({ malId: 34572, anilistId: 97940, episode: 2 }), [
    'https://megaplay.buzz/stream/mal/34572/2/sub',
    'https://megaplay.buzz/stream/ani/97940/2/sub',
  ]);
});

test('embedUrlCandidates refuses ids and episodes that cannot exist', () => {
  assert.deepEqual(embedUrlCandidates({}), []);
  assert.deepEqual(embedUrlCandidates({ malId: 0, anilistId: 0, episode: 1 }), []);
  assert.deepEqual(embedUrlCandidates({ malId: 'abc', episode: 1 }), []);
  assert.deepEqual(embedUrlCandidates({ malId: 34572, episode: 0 }), []);
});

test('resolveStreams refuses an episode beyond the known total', async () => {
  const streams = await resolveStreams({
    malId: 16498,
    episode: 99,
    audio: 'sub',
    anilistMeta: { totalEpisodes: 25 },
  });
  assert.deepEqual(streams, []);
});

test('resolveStreams keeps the id-keyed embed when getSources answers 403', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/stream/getSources')) return new Response('forbidden', { status: 403 });
    if (String(url).includes('/stream/mal/36838/2/')) return new Response(PLAYER_HTML.replaceAll('36088', '41072'), { status: 200 });
    return new Response(ERROR_HTML, { status: 200 });
  };
  try {
    const out = await resolveStreams({ malId: 36838, anilistId: 100784, episode: 2, audio: 'sub' });
    assert.equal(out.length, 1);
    assert.equal(out[0].url, 'https://megaplay.buzz/stream/mal/36838/2/sub');
    assert.equal(out[0].megaplayFileId, '41072');
    assert.equal(out[0].direct, undefined, 'no direct file without getSources');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('resolveStreams drops an episode getSources says has no file', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/stream/getSources')) return new Response(JSON.stringify({ enc: '' }), { status: 200 });
    return new Response(PLAYER_HTML, { status: 200 });
  };
  try {
    assert.deepEqual(await resolveStreams({ malId: 36838, episode: 2 }), []);
  } finally {
    globalThis.fetch = realFetch;
  }
});
