import { decodeDocument, encodeFields } from './firestoreValues.js';

const API_ROOT = 'https://firestore.googleapis.com/v1';
const MAX_PHOTOS = 100;

/** Photo metadata in Firestore (Google Cloud), stored as users/{userId}/photos/{photoId}. */
export const createPhotoRepository = ({ projectId, getAccessToken, fetchImpl = fetch }) => {
  const root = `${API_ROOT}/projects/${projectId}/databases/(default)/documents`;
  const userPath = (userId) => `${root}/users/${encodeURIComponent(userId)}`;
  const photoPath = (userId, photoId) => `${userPath(userId)}/photos/${encodeURIComponent(photoId)}`;

  const request = async (url, { method = 'GET', body } = {}) => {
    const response = await fetchImpl(url, {
      method,
      headers: {
        authorization: `Bearer ${await getAccessToken()}`,
        'content-type': 'application/json',
      },
      body: body && JSON.stringify(body),
    });
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(`Firestore ${method} failed (${response.status}): ${await response.text()}`);
    }
    return response.json();
  };

  return {
    async create(userId, photoId, data) {
      const url = `${userPath(userId)}/photos?documentId=${encodeURIComponent(photoId)}`;
      return decodeDocument(await request(url, { method: 'POST', body: { fields: encodeFields(data) } }));
    },

    async get(userId, photoId) {
      const document = await request(photoPath(userId, photoId));
      return document && decodeDocument(document);
    },

    async list(userId) {
      const query = `orderBy=${encodeURIComponent('createdAt desc')}&pageSize=${MAX_PHOTOS}`;
      const page = await request(`${userPath(userId)}/photos?${query}`);
      return (page?.documents ?? []).map(decodeDocument);
    },

    /** Updates only the given fields. Returns null when the photo no longer exists. */
    async update(userId, photoId, changes) {
      const mask = Object.keys(changes).map((key) => `updateMask.fieldPaths=${key}`).join('&');
      const url = `${photoPath(userId, photoId)}?${mask}&currentDocument.exists=true`;
      const document = await request(url, { method: 'PATCH', body: { fields: encodeFields(changes) } });
      return document && decodeDocument(document);
    },

    async remove(userId, photoId) {
      await request(photoPath(userId, photoId), { method: 'DELETE' });
    },
  };
};
