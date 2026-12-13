import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { requireUser } from './auth.js';

const MAX_UPLOAD = '10mb';
const MAX_TITLE_LENGTH = 80;
const REQUESTS_PER_MINUTE = 120;
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

const toPublicPhoto = ({ id, title, status, createdAt, width, height, photoUrl, thumbUrl }) =>
  ({ id, title, status, createdAt, width, height, photoUrl, thumbUrl });

export const createApp = ({ photos, storage, shareLinks, verifyToken, webOrigins }) => {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.get('/healthz', (req, res) => res.json({ status: 'ok' }));
  app.use(cors({ origin: webOrigins }));
  app.use(rateLimit({
    windowMs: 60_000, limit: REQUESTS_PER_MINUTE, standardHeaders: true, legacyHeaders: false,
  }));

  // Public: the signature in the link is the permission.
  app.get('/api/shared/:token', async (req, res) => {
    const share = shareLinks.verify(req.params.token);
    const photo = share && await photos.get(share.userId, share.photoId);
    if (!photo) return res.status(404).json({ error: 'This link is invalid or has expired' });
    const [linked] = await storage.withLinks([photo]);
    return res.json({ title: linked.title, photoUrl: linked.photoUrl });
  });

  app.use('/api', requireUser(verifyToken));

  app.get('/api/photos', async (req, res) => {
    const linked = await storage.withLinks(await photos.list(req.user.id));
    res.json({ photos: linked.map(toPublicPhoto) });
  });

  app.post('/api/photos', express.raw({ type: Object.keys(EXTENSIONS), limit: MAX_UPLOAD }), async (req, res) => {
    const contentType = req.headers['content-type'];
    const title = String(req.query.title ?? '').trim();
    if (!EXTENSIONS[contentType] || !Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(415).json({ error: 'Send a JPEG, PNG or WebP image' });
    }
    if (!title || title.length > MAX_TITLE_LENGTH) {
      return res.status(400).json({ error: `Title must be 1-${MAX_TITLE_LENGTH} characters` });
    }
    const id = randomUUID();
    const blobPath = `${req.user.id}/${id}.${EXTENSIONS[contentType]}`;
    // The record must exist before the blob: the upload event triggers the function at once.
    const photo = await photos.create(req.user.id, id, {
      title, blobPath, status: 'processing', createdAt: new Date(),
    });
    try {
      await storage.save(blobPath, req.body, contentType);
    } catch (error) {
      await photos.remove(req.user.id, id);
      throw error;
    }
    return res.status(201).json({ photo: toPublicPhoto(photo) });
  });

  app.post('/api/photos/:id/share', async (req, res) => {
    const photo = await photos.get(req.user.id, req.params.id);
    if (!photo) return res.status(404).json({ error: 'Photo not found' });
    return res.json(shareLinks.create(req.user.id, photo.id));
  });

  app.delete('/api/photos/:id', async (req, res) => {
    const photo = await photos.get(req.user.id, req.params.id);
    if (!photo) return res.status(404).json({ error: 'Photo not found' });
    await storage.remove(photo);
    await photos.remove(req.user.id, photo.id);
    return res.status(204).end();
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === 'entity.too.large') {
      return res.status(413).json({ error: 'The image is larger than 10 MB' });
    }
    console.error('Request failed:', req.method, req.path, error);
    return res.status(500).json({ error: 'Something went wrong, please try again' });
  });

  return app;
};
