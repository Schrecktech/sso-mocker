import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startTestMocker } from '../helpers/mocker.js';
import { discoverEndpoints, performAuthorizationCode } from '../helpers/oidc-client.js';
import type { MockerInstance } from '../../src/server.js';

describe('Authorization Code Flow', () => {
  let mocker: MockerInstance;
  let authorizationEndpoint: string;
  let tokenEndpoint: string;

  beforeAll(async () => {
    mocker = await startTestMocker();
    const disco = await discoverEndpoints(mocker.issuer);
    authorizationEndpoint = disco.authorization_endpoint;
    tokenEndpoint = disco.token_endpoint;
  });

  afterAll(async () => {
    await mocker.stop();
  });

  describe('OIDC mode (scope includes openid)', () => {
    it('returns access_token and id_token', async () => {
      const result = await performAuthorizationCode(
        mocker.issuer,
        authorizationEndpoint,
        tokenEndpoint,
        'my-spa',
        'http://localhost:3000/callback',
        'openid profile email',
      );

      expect(result.error).toBeUndefined();
      expect(result.status).toBe(200);
      expect(result.body.access_token).toBeDefined();
      expect(result.body.id_token).toBeDefined();
      expect(result.body.token_type).toBe('Bearer');
    });
  });

  describe('Pure OAuth2 mode (no openid scope)', () => {
    it('returns access_token without id_token', async () => {
      const result = await performAuthorizationCode(
        mocker.issuer,
        authorizationEndpoint,
        tokenEndpoint,
        'my-spa',
        'http://localhost:3000/callback',
        'profile email',
      );

      expect(result.error).toBeUndefined();
      expect(result.status).toBe(200);
      expect(result.body.access_token).toBeDefined();
      expect(result.body.id_token).toBeUndefined();
      expect(result.body.token_type).toBe('Bearer');
    });
  });
});
