import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createApp } from '../src/app.js';
import { createTokenVerifier } from '../src/auth.js';
import { createShareLinks } from '../src/shareLinks.js';

const TENANT = 'tenant-1';
const CLIENT = 'client-1';
let store, server, base, keys;

const photos = {
  create: async (user, id, data) => { store = { ...store, [`${user}/${id}`]: { id, ...data } }; return { id, ...data }; },
  get: async (user, id) => store[`${user}/${id}`] ?? null,
  list: async (user) => Object.entries(store).filter(([key]) => key.startsWith(`${user}/`)).map(([, photo]) => photo),
  remove: async (user, id) => { store = Object.fromEntries(Object.entries(store).filter(([key]) => key !== `${user}/${id}`)); },
};
let failSave = false;
const storage = {
  save: async () => { if (failSave) throw new Error('storage down'); },
  withLinks: async (list) => list.map((photo) => ({ ...photo, photoUrl: `https://blob/${photo.blobPath}` })),
  remove: async () => {},
};

const tokenFor = (oid, { audience = CLIENT, scp = 'access_as_user', exp = '5m' } = {}) =>
  new SignJWT({ oid, scp }).setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(`https://login.microsoftonline.com/${TENANT}/v2.0`)
    .setAudience(audience).setIssuedAt().setExpirationTime(exp).sign(keys.privateKey);

const call = async (path, { user, token, ...init } = {}) => {
  const bearer = token ?? (user && await tokenFor(user));
  return fetch(base + path, { ...init, headers: { ...init.headers, ...(bearer && { authorization: `Bearer ${bearer}` }) } });
};
const upload = (user, title = 'Cat', type = 'image/png') =>
  call(`/api/photos?title=${encodeURIComponent(title)}`, { user, method: 'POST', headers: { 'content-type': type }, body: Buffer.from('image') });

before(async () => {
  keys = await generateKeyPair('RS256');
  const jwk = { ...await exportJWK(keys.publicKey), kid: 'k1', alg: 'RS256' };
  const app = createApp({
    photos, storage, webOrigins: ['https://web.test'],
    shareLinks: createShareLinks({ signingKey: 'test-only-key' }),
    verifyToken: createTokenVerifier({ tenantId: TENANT, clientId: CLIENT, keySet: createLocalJWKSet({ keys: [jwk] }) }),
  });
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(() => { store = {}; failSave = false; });
after(() => server.close());

test('health check needs no sign-in', async () => assert.equal((await call('/healthz')).status, 200));

test('rejects requests without a valid token', async () => {
  assert.equal((await call('/api/photos')).status, 401);
  assert.equal((await call('/api/photos', { token: 'garbage' })).status, 401);
  assert.equal((await call('/api/photos', { token: await tokenFor('u1', { audience: 'other' }) })).status, 401);
  assert.equal((await call('/api/photos', { token: await tokenFor('u1', { scp: 'other' }) })).status, 401);
  assert.equal((await call('/api/photos', { token: await tokenFor('u1', { exp: '-1m' }) })).status, 401);
});

test('stores an upload as processing and lists it only for its owner', async () => {
  const response = await upload('u1');
  assert.equal(response.status, 201);
  assert.equal((await response.json()).photo.status, 'processing');
  assert.equal((await (await call('/api/photos', { user: 'u1' })).json()).photos.length, 1);
  assert.equal((await (await call('/api/photos', { user: 'u2' })).json()).photos.length, 0);
});

test('rejects wrong file types and bad titles', async () => {
  assert.equal((await upload('u1', 'Cat', 'text/html')).status, 415);
  assert.equal((await upload('u1', '  ')).status, 400);
  assert.equal((await upload('u1', 'x'.repeat(81))).status, 400);
});

test('removes the record when storing the file fails', async () => {
  failSave = true;
  assert.equal((await upload('u1')).status, 500);
  assert.deepEqual(store, {});
});

test('a share link opens without sign-in, a changed one does not', async () => {
  const { photo } = await (await upload('u1')).json();
  const { token } = await (await call(`/api/photos/${photo.id}/share`, { user: 'u1', method: 'POST' })).json();
  assert.equal((await call(`/api/shared/${token}`)).status, 200);
  assert.equal((await call(`/api/shared/x${token}`)).status, 404);
  assert.equal((await call(`/api/photos/${photo.id}/share`, { user: 'u2', method: 'POST' })).status, 404);
});

test('share links expire', () => {
  let time = 0;
  const links = createShareLinks({ signingKey: 'k', now: () => time });
  const { token, expiresAt } = links.create('u1', 'p1');
  assert.equal(links.verify(token).photoId, 'p1');
  time = expiresAt + 1;
  assert.equal(links.verify(token), null);
});

test('only the owner can delete a photo', async () => {
  const { photo } = await (await upload('u1')).json();
  assert.equal((await call(`/api/photos/${photo.id}`, { user: 'u2', method: 'DELETE' })).status, 404);
  assert.equal((await call(`/api/photos/${photo.id}`, { user: 'u1', method: 'DELETE' })).status, 204);
});
