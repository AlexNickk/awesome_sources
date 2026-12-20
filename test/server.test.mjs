import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer } from '../src/server.mjs';

function startTestServer() {
  return new Promise((resolve) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolve({
        port,
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise((res) => server.close(res)),
      });
    });
  });
}

test('server answers CORS preflight OPTIONS requests cleanly', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/manifest.json`, { method: 'OPTIONS' });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
  } finally {
    await srv.close();
  }
});

test('health endpoint reports engines and status ok', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/health`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.status, 'ok');
    assert.ok(Array.isArray(data.engines));
    assert.ok(data.engines.length >= 3);
  } finally {
    await srv.close();
  }
});

test('repo index complies with AnimeSaga / Aniyomi web spec', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/repo.json`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');

    const data = await res.json();
    assert.equal(typeof data.name, 'string');
    assert.ok(Array.isArray(data.addons));
    assert.ok(data.addons.length >= 1);

    const addon = data.addons[0];
    assert.ok(addon.id);
    assert.ok(addon.name);
    assert.ok(addon.manifestUrl.startsWith('http'));
  } finally {
    await srv.close();
  }
});

test('addon manifest conforms to open addon spec', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/manifest.json`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.protocol, 'animesaga');
    assert.deepEqual(data.resources, ['stream']);
    assert.ok(Array.isArray(data.idPrefixes));
  } finally {
    await srv.close();
  }
});

test('stream resolver returns valid streams schema without throwing', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/stream/21/1.json?title=One+Piece&audio=sub`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data.streams));
  } finally {
    await srv.close();
  }
});

import { isPlaceholderUrl } from '../src/engines/index.js';

test('placeholder player links are never offered', () => {
  assert.equal(isPlaceholderUrl('https://gogoanime.com.by/streaming.php?id=none&ep=107257&server=none&type=sub'), true);
  assert.equal(isPlaceholderUrl('https://x.example/embed/undefined'), true);
  assert.equal(isPlaceholderUrl('not a url'), true);
  assert.equal(isPlaceholderUrl('https://megaplay.buzz/stream/s-2/107257/sub'), false);
  assert.equal(isPlaceholderUrl('https://cache.libria.fun/videos/media/ts/9542/1/1080/a.m3u8?countryIso=IN'), false);
});

test('relay budget: AWESOME_SOURCES_RELAY_DAILY_GB unset means no limit', async () => {
  const { relayBudgetLeft, relayUsage } = await import('../src/utils/relay.mjs');
  assert.equal(relayBudgetLeft(), true);
  assert.equal(relayUsage().budgetBytes, null);
});

test('megaplayIdentity reads the ids an id-keyed embed address carries', async () => {
  const { megaplayIdentity } = await import('../src/server.mjs');
  assert.deepEqual(megaplayIdentity('https://megaplay.buzz/stream/mal/41353/6/sub'), { malId: 41353, episode: 6 });
  assert.deepEqual(megaplayIdentity('https://megaplay.buzz/stream/ani/116006/6/dub'), { anilistId: 116006, episode: 6 });
  assert.deepEqual(megaplayIdentity('https://megaplay.buzz/stream/s-2/27719/sub'), {});
});
