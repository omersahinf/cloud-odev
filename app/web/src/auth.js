import { InteractionRequiredAuthError, PublicClientApplication } from '@azure/msal-browser';

const scopes = [import.meta.env.VITE_API_SCOPE];
const client = new PublicClientApplication({
  auth: {
    clientId: import.meta.env.VITE_ENTRA_CLIENT_ID,
    authority: `https://login.microsoftonline.com/${import.meta.env.VITE_ENTRA_TENANT_ID}`,
    redirectUri: `${location.origin}/`,
  },
  cache: { cacheLocation: 'sessionStorage' },
});

/** Finishes a running sign-in. Returns the account, or null when signed out. */
export const initAuth = async () => {
  await client.initialize();
  const result = await client.handleRedirectPromise();
  const account = result?.account ?? client.getAllAccounts()[0] ?? null;
  client.setActiveAccount(account);
  return { account, justSignedIn: Boolean(result) };
};

export const signIn = () => client.loginRedirect({ scopes, prompt: 'select_account' });
export const signOut = () => client.logoutRedirect();

export const getAccessToken = async () => {
  try {
    return (await client.acquireTokenSilent({ scopes })).accessToken;
  } catch (error) {
    if (error instanceof InteractionRequiredAuthError) await client.acquireTokenRedirect({ scopes });
    throw error;
  }
};
