import sharp from 'sharp';

const THUMB_SIZE = 480;
const MAX_PIXELS = 50_000_000;
const SUBJECT = /\/containers\/[^/]+\/blobs\/(?<path>(?<userId>[^/]+)\/(?<photoId>[^/.]+)\.\w+)$/;

export const parseUploadEvent = (message) => {
  const event = typeof message === 'string' ? JSON.parse(message) : message;
  const match = SUBJECT.exec(event.subject ?? '');
  if (!match) throw new Error(`Unexpected event subject: ${event.subject}`);
  return { ...match.groups };
};

export const resizeImage = async (original) => {
  const { data, info } = await sharp(original, { limitInputPixels: MAX_PIXELS })
    .rotate() // apply the EXIF orientation of phone photos
    .resize(THUMB_SIZE, THUMB_SIZE, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
};

/** BlobCreated event -> read the photo -> write a thumbnail -> update Firestore. */
export const createThumbnailHandler = ({ photos, readPhoto, writeThumb }) => async (message, context) => {
  const { path, userId, photoId } = parseUploadEvent(message);
  context.log(`Creating thumbnail for photo ${photoId}`);
  const thumb = await resizeImage(await readPhoto(path));
  const thumbPath = `${userId}/${photoId}.webp`;
  await writeThumb(thumbPath, thumb.data);
  const updated = await photos.update(userId, photoId, {
    status: 'ready', thumbPath, width: thumb.width, height: thumb.height,
  });
  context.log(updated ? `Photo ${photoId} is ready` : `Photo ${photoId} was deleted meanwhile`);
};
