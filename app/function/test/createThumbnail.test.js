import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { createThumbnailHandler, parseUploadEvent } from '../src/createThumbnail.js';

const event = { subject: '/blobServices/default/containers/photos/blobs/user-1/photo-1.png' };
const context = { log: () => {} };

test('reads user and photo id from the event', () => {
  const expected = { path: 'user-1/photo-1.png', userId: 'user-1', photoId: 'photo-1' };
  assert.deepEqual(parseUploadEvent(event), expected);
  assert.deepEqual(parseUploadEvent(JSON.stringify(event)), expected);
  assert.throws(() => parseUploadEvent({ subject: '/other' }), /Unexpected event/);
});

test('writes a small WebP and marks the photo as ready', async () => {
  const original = await sharp({ create: { width: 1200, height: 600, channels: 3, background: 'red' } }).png().toBuffer();
  let written, update;
  await createThumbnailHandler({
    readPhoto: async () => original,
    writeThumb: async (path, data) => { written = { path, data }; },
    photos: { update: async (...args) => { update = args; return {}; } },
  })(event, context);
  assert.equal(written.path, 'user-1/photo-1.webp');
  assert.equal((await sharp(written.data).metadata()).format, 'webp');
  assert.deepEqual(update, ['user-1', 'photo-1', { status: 'ready', thumbPath: 'user-1/photo-1.webp', width: 480, height: 240 }]);
});

test('fails on a broken image so that the queue retries it', async () => {
  const handler = createThumbnailHandler({ readPhoto: async () => Buffer.from('nope'), writeThumb: async () => {}, photos: {} });
  await assert.rejects(handler(event, context));
});
