import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requireEnv } from '../../shared/config.js';
import { createGcpTokenProvider } from '../../shared/gcpToken.js';
import { createPhotoRepository } from '../../shared/photoRepository.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

test('requireEnv names every missing setting', () => {
  assert.throws(() => requireEnv(['A', 'B', 'C'], { A: '1' }), /B, C/);
});

test('exchanges the Azure token for a Google token and caches it', async () => {
  const calls = [];
  let time = 0;
  const getToken = createGcpTokenProvider({
    getAzureToken: async () => 'azure-token', providerAudience: 'aud', serviceAccount: 'sa@p', now: () => time,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return url.includes('sts') ? json({ access_token: 'sts-token' })
        : json({ accessToken: `google-${calls.length}`, expireTime: new Date(time + 3_600_000).toISOString() });
    },
  });
  assert.equal(await getToken(), 'google-2');
  assert.equal(JSON.parse(calls[0].init.body).subjectToken, 'azure-token');
  assert.equal(calls[1].init.headers.authorization, 'Bearer sts-token');
  assert.equal(await getToken(), 'google-2');
  time = 3_500_000;
  assert.equal(await getToken(), 'google-4');
});

test('repository maps Firestore documents and reports errors', async () => {
  const replies = [
    json({ documents: [{ name: 'x/photos/p1', fields: { title: { stringValue: 'Cat' }, width: { integerValue: '4' } } }] }),
    json({}, 404),
    json({ error: 'denied' }, 403),
  ];
  const photos = createPhotoRepository({ projectId: 'p', getAccessToken: async () => 't', fetchImpl: async () => replies.shift() });
  assert.deepEqual(await photos.list('u1'), [{ id: 'p1', title: 'Cat', width: 4 }]);
  assert.equal(await photos.get('u1', 'nope'), null);
  await assert.rejects(photos.list('u1'), /403/);
});
