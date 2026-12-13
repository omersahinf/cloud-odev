import { getAccessToken } from './auth.js';

const API_URL = import.meta.env.VITE_API_URL;

const request = async (path, { isPublic = false, headers = {}, ...init } = {}) => {
  const authorization = isPublic ? {} : { authorization: `Bearer ${await getAccessToken()}` };
  const response = await fetch(API_URL + path, { ...init, headers: { ...headers, ...authorization } });
  if (response.status === 204) return null;
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? 'The server could not be reached');
  return body;
};

export const listPhotos = async () => (await request('/api/photos')).photos;
export const uploadPhoto = (file, title) => request(`/api/photos?title=${encodeURIComponent(title)}`, {
  method: 'POST', body: file, headers: { 'content-type': file.type },
});
export const deletePhoto = (id) => request(`/api/photos/${id}`, { method: 'DELETE' });
export const sharePhoto = (id) => request(`/api/photos/${id}/share`, { method: 'POST' });
export const getSharedPhoto = (token) => request(`/api/shared/${encodeURIComponent(token)}`, { isPublic: true });
