const STS_URL = 'https://sts.googleapis.com/v1/token';
const IAM_URL = 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts';
const CLOUD_PLATFORM_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
const DATASTORE_SCOPE = 'https://www.googleapis.com/auth/datastore';
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

const postJson = async (fetchImpl, url, body, headers = {}) => {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`Google token exchange failed (${response.status}): ${await response.text()}`);
  }
  return response.json();
};

/**
 * Azure -> Google Cloud without any stored key (workload identity federation):
 * Entra token of the managed identity -> Google STS token -> service account token.
 */
export const createGcpTokenProvider = ({
  getAzureToken, providerAudience, serviceAccount, fetchImpl = fetch, now = Date.now,
}) => {
  let cached = null;

  return async () => {
    if (cached && cached.expiresAt - REFRESH_MARGIN_MS > now()) return cached.token;

    const federated = await postJson(fetchImpl, STS_URL, {
      grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
      requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
      subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt',
      subjectToken: await getAzureToken(),
      audience: providerAudience,
      scope: CLOUD_PLATFORM_SCOPE,
    });
    const result = await postJson(
      fetchImpl,
      `${IAM_URL}/${serviceAccount}:generateAccessToken`,
      { scope: [DATASTORE_SCOPE] },
      { authorization: `Bearer ${federated.access_token}` },
    );
    cached = { token: result.accessToken, expiresAt: Date.parse(result.expireTime) };
    return cached.token;
  };
};
