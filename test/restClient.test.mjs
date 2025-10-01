import assert from 'assert';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { BackpackRestClient } = require('../src/Restclient.js');

describe('BackpackRestClient', () => {
  it('should build public request without signature', async () => {
    const client = new BackpackRestClient('', '');
    // Intercept axios with adapter to avoid network
    client.client.defaults.adapter = async (config) => {
      assert.ok(config.url.startsWith('/api/v1/markets'));
      assert.strictEqual(config.method, 'get');
      assert.ok(!config.headers['X-API-KEY']);
      return { data: { ok: true }, status: 200, statusText: 'OK', headers: {}, config };
    };
    const res = await client.getMarkets();
    assert.deepStrictEqual(res, { ok: true });
  });

  it('should sign private request with ED25519 headers', async () => {
    // 64-byte random secret for test only
    const secret = Buffer.alloc(64, 1).toString('base64');
    const key = Buffer.alloc(32, 2).toString('base64');
    const client = new BackpackRestClient(key, secret);
    client.client.defaults.adapter = async (config) => {
      assert.ok(config.url.startsWith('/api/v1/account'));
      assert.strictEqual(config.method, 'get');
      assert.ok(config.headers['X-API-KEY']);
      assert.ok(config.headers['X-TIMESTAMP']);
      assert.ok(config.headers['X-SIGNATURE']);
      assert.ok(config.headers['X-WINDOW']);
      return { data: { ok: true }, status: 200, statusText: 'OK', headers: {}, config };
    };
    const res = await client.getAccount();
    assert.deepStrictEqual(res, { ok: true });
  });
});


