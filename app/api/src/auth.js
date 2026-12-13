import { createRemoteJWKSet, jwtVerify } from 'jose';

const REQUIRED_SCOPE = 'access_as_user';

/** Verifies Entra ID access tokens: signature, issuer, audience, expiry and scope. */
export const createTokenVerifier = ({ tenantId, clientId, keySet }) => {
  const authority = `https://login.microsoftonline.com/${tenantId}`;
  const keys = keySet ?? createRemoteJWKSet(new URL(`${authority}/discovery/v2.0/keys`));

  return async (token) => {
    const { payload } = await jwtVerify(token, keys, {
      issuer: `${authority}/v2.0`,
      audience: clientId,
      algorithms: ['RS256'],
    });
    if (!(payload.scp ?? '').split(' ').includes(REQUIRED_SCOPE)) throw new Error('Missing scope');
    if (!payload.oid) throw new Error('Missing oid claim');
    return { id: payload.oid, name: payload.name ?? 'User' };
  };
};

export const requireUser = (verifyToken) => async (req, res, next) => {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) return res.status(401).json({ error: 'Sign in required' });
  try {
    req.user = await verifyToken(token);
  } catch (error) {
    console.warn('Token rejected:', error.message);
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
  return next();
};
