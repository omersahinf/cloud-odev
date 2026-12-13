import { ManagedIdentityCredential } from '@azure/identity';
import { BlobServiceClient } from '@azure/storage-blob';
import { requireEnv } from '../../shared/config.js';
import { createGcpTokenProvider } from '../../shared/gcpToken.js';
import { createPhotoRepository } from '../../shared/photoRepository.js';
import { createApp } from './app.js';
import { createTokenVerifier } from './auth.js';
import { createPhotoStorage } from './photoStorage.js';
import { createShareLinks } from './shareLinks.js';

const env = requireEnv([
  'AZURE_CLIENT_ID', 'ENTRA_TENANT_ID', 'ENTRA_API_CLIENT_ID', 'STORAGE_ACCOUNT', 'PHOTOS_CONTAINER',
  'THUMBS_CONTAINER', 'WEB_ORIGINS', 'SHARE_SIGNING_KEY', 'GCP_PROJECT_ID', 'GCP_PROVIDER_AUDIENCE',
  'GCP_SERVICE_ACCOUNT', 'GCP_FEDERATION_SCOPE',
]);
const port = Number(process.env.PORT ?? 8080);
const credential = new ManagedIdentityCredential({ clientId: env.AZURE_CLIENT_ID });

const app = createApp({
  photos: createPhotoRepository({
    projectId: env.GCP_PROJECT_ID,
    getAccessToken: createGcpTokenProvider({
      getAzureToken: async () => (await credential.getToken(env.GCP_FEDERATION_SCOPE)).token,
      providerAudience: env.GCP_PROVIDER_AUDIENCE,
      serviceAccount: env.GCP_SERVICE_ACCOUNT,
    }),
  }),
  storage: createPhotoStorage({
    blobService: new BlobServiceClient(`https://${env.STORAGE_ACCOUNT}.blob.core.windows.net`, credential),
    photosContainer: env.PHOTOS_CONTAINER,
    thumbsContainer: env.THUMBS_CONTAINER,
  }),
  shareLinks: createShareLinks({ signingKey: env.SHARE_SIGNING_KEY }),
  verifyToken: createTokenVerifier({ tenantId: env.ENTRA_TENANT_ID, clientId: env.ENTRA_API_CLIENT_ID }),
  webOrigins: env.WEB_ORIGINS.split(','),
});

const server = app.listen(port, () => console.log(`API listening on ${port}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
