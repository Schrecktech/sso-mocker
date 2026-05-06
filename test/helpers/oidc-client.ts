/**
 * OIDC test helper — lightweight fetch-based client for integration tests.
 */

import { randomBytes, createHash } from 'node:crypto';

export async function discoverEndpoints(issuer: string) {
  const res = await fetch(`${issuer}/.well-known/openid-configuration`);
  return res.json();
}

/**
 * Perform a client_credentials grant.
 *
 * Uses HTTP Basic authentication (client_secret_basic) which is the default
 * auth method for the `my-backend` client defined in default.yaml.
 */
export async function performClientCredentials(
  tokenEndpoint: string,
  clientId: string,
  clientSecret: string,
  scope?: string,
) {
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    ...(scope ? { scope } : {}),
  });

  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

  const res = await fetch(tokenEndpoint, {
    method: 'POST',
    body,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Basic ${credentials}`,
    },
  });

  return { status: res.status, body: await res.json() };
}

function generatePKCE() {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

/**
 * Drive the full authorization code flow (with PKCE) against auto-login mode.
 *
 * Follows the redirect chain: /auth → /interaction (login) → /auth →
 * /interaction (consent) → redirect_uri?code=... then exchanges the code.
 */
export async function performAuthorizationCode(
  issuer: string,
  authorizationEndpoint: string,
  tokenEndpoint: string,
  clientId: string,
  redirectUri: string,
  scope: string,
) {
  const { verifier, challenge } = generatePKCE();
  const state = randomBytes(16).toString('hex');

  const authUrl = new URL(authorizationEndpoint);
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', scope);
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', challenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  // Follow the redirect chain, accumulating cookies
  let cookies: string[] = [];
  let location = authUrl.toString();

  for (let i = 0; i < 10; i++) {
    const res = await fetch(location, {
      redirect: 'manual',
      headers: cookies.length > 0 ? { cookie: cookies.join('; ') } : {},
    });

    const setCookies = res.headers.getSetCookie?.() ?? [];
    for (const sc of setCookies) {
      const [nameVal] = sc.split(';');
      const [name] = nameVal.split('=');
      cookies = cookies.filter((c) => !c.startsWith(`${name}=`));
      cookies.push(nameVal);
    }

    const nextLocation = res.headers.get('location');
    if (!nextLocation) {
      return { error: `No redirect at step ${i}, status ${res.status}` };
    }

    // If the redirect points to our redirect_uri, we have the code
    if (nextLocation.startsWith(redirectUri)) {
      const callbackUrl = new URL(nextLocation);
      const code = callbackUrl.searchParams.get('code');
      const returnedState = callbackUrl.searchParams.get('state');

      if (!code) {
        return { error: `No code in callback: ${nextLocation}` };
      }
      if (returnedState !== state) {
        return { error: `State mismatch: expected ${state}, got ${returnedState}` };
      }

      // Exchange code for tokens
      const tokenRes = await fetch(tokenEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          client_id: clientId,
          code_verifier: verifier,
        }),
      });

      return { status: tokenRes.status, body: await tokenRes.json() };
    }

    // Resolve relative URLs
    location = nextLocation.startsWith('http')
      ? nextLocation
      : new URL(nextLocation, issuer).toString();
  }

  return { error: 'Too many redirects' };
}
