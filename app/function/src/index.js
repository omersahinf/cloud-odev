import { app } from '@azure/functions';
import { ManagedIdentityCredential } from '@azure/identity';
import { BlobServiceClient } from '@azure/storage-blob';
import { requireEnv } from '../../shared/config.js';
import { createGcpTokenProvider } from '../../shared/gcpToken.js';
import { createPhotoRepository } from '../../shared/photoRepository.js';
import { createThumbnailHandler } from './createThumbnail.js';

const env = requireEnv([
  'AZURE_CLIENT_ID', 'STORAGE_ACCOUNT', 'PHOTOS_CONTAINER', 'THUMBS_CONTAINER',
  'GCP_PROJECT_ID', 'GCP_PROVIDER_AUDIENCE', 'GCP_SERVICE_ACCOUNT', 'GCP_FEDERATION_SCOPE',
]);
const credential = new ManagedIdentityCredential({ clientId: env.AZURE_CLIENT_ID });
const blobs = new BlobServiceClient(`https://${env.STORAGE_ACCOUNT}.blob.core.windows.net`, credential);
const originals = blobs.getContainerClient(env.PHOTOS_CONTAINER);
const thumbs = blobs.getContainerClient(env.THUMBS_CONTAINER);

// Event Grid puts every BlobCreated event of the photos container on this queue.
app.storageQueue('createThumbnail', {
  queueName: '%UPLOAD_QUEUE%',
  connection: 'PhotoStorage',
  handler: createThumbnailHandler({
    photos: createPhotoRepository({
      projectId: env.GCP_PROJECT_ID,
      getAccessToken: createGcpTokenProvider({
        getAzureToken: async () => (await credential.getToken(env.GCP_FEDERATION_SCOPE)).token,
        providerAudience: env.GCP_PROVIDER_AUDIENCE,
        serviceAccount: env.GCP_SERVICE_ACCOUNT,
      }),
    }),
    readPhoto: (path) => originals.getBlobClient(path).downloadToBuffer(),
    writeThumb: (path, data) => thumbs.getBlockBlobClient(path).uploadData(data, {
      blobHTTPHeaders: { blobContentType: 'image/webp' },
    }),
  }),
});
