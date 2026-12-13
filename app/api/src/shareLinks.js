import { createHmac, timingSafeEqual } from 'node:crypto';

const SHARE_LIFETIME_MS = 24 * 60 * 60 * 1000;

/** Creates and checks share links signed with the key kept in Azure Key Vault. */
export const createShareLinks = ({ signingKey, now = Date.now }) => {
  const sign = (payload) => createHmac('sha256', signingKey).update(payload).digest();

  return {
    create(userId, photoId) {
      const expiresAt = now() + SHARE_LIFETIME_MS;
      const payload = Buffer.from(JSON.stringify({ userId, photoId, expiresAt })).toString('base64url');
      return { token: `${payload}.${sign(payload).toString('base64url')}`, expiresAt };
    },

    /** Returns the payload, or null when the link is forged, malformed or expired. */
    verify(token) {
      const [payload, signature] = token.split('.');
      if (!payload || !signature) return null;
      const actual = Buffer.from(signature, 'base64url');
      const expected = sign(payload);
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
      return data.expiresAt > now() ? data : null;
    },
  };
};
