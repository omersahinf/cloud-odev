import { BlobSASPermissions, generateBlobSASQueryParameters } from '@azure/storage-blob';

const LINK_LIFETIME_MS = 15 * 60 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000;

/** Private blob containers. Browsers only ever get short-lived, read-only links. */
export const createPhotoStorage = ({ blobService, photosContainer, thumbsContainer }) => {
  const blob = (container, path) => blobService.getContainerClient(container).getBlockBlobClient(path);

  const createSigner = async () => {
    const startsOn = new Date(Date.now() - CLOCK_SKEW_MS);
    const expiresOn = new Date(Date.now() + LINK_LIFETIME_MS);
    const key = await blobService.getUserDelegationKey(startsOn, expiresOn);
    return (container, path) => {
      const permissions = BlobSASPermissions.parse('r');
      const sas = generateBlobSASQueryParameters(
        { containerName: container, blobName: path, permissions, startsOn, expiresOn },
        key,
        blobService.accountName,
      );
      return `${blob(container, path).url}?${sas}`;
    };
  };

  return {
    async save(path, content, contentType) {
      await blob(photosContainer, path).uploadData(content, {
        blobHTTPHeaders: { blobContentType: contentType },
      });
    },

    async withLinks(photos) {
      if (photos.length === 0) return [];
      const sign = await createSigner();
      return photos.map((photo) => ({
        ...photo,
        photoUrl: sign(photosContainer, photo.blobPath),
        thumbUrl: photo.thumbPath ? sign(thumbsContainer, photo.thumbPath) : null,
      }));
    },

    async remove(photo) {
      await blob(photosContainer, photo.blobPath).deleteIfExists();
      if (photo.thumbPath) await blob(thumbsContainer, photo.thumbPath).deleteIfExists();
    },
  };
};
