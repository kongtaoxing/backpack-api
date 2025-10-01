'use strict';

const axios = require('axios');
const nacl = require('tweetnacl');

class BackpackRestClient {
  constructor(apiKeyBase64, apiSecretBase64, options = {}) {
    this.apiKey = apiKeyBase64 || '';
    this.apiSecretBase64 = apiSecretBase64 || '';

    const defaultBaseURL = 'https://api.backpack.exchange';
    this.baseURL = options.baseURL || defaultBaseURL;

    this.defaultWindowMs = typeof options.window === 'number' ? options.window : 5000;

    this.signRequest = typeof options.signRequest === 'function'
      ? options.signRequest
      : this.defaultSignRequest.bind(this);

    // Normalize ED25519 keys
    this.secretKeyBytes = undefined;
    try {
      if (this.apiSecretBase64) {
        const raw = Buffer.from(this.apiSecretBase64, 'base64');
        if (raw.length === 32) {
          const keyPair = nacl.sign.keyPair.fromSeed(new Uint8Array(raw));
          this.secretKeyBytes = keyPair.secretKey;
          if (!this.apiKey) {
            this.apiKey = Buffer.from(keyPair.publicKey).toString('base64');
          }
        } else if (raw.length === 64) {
          this.secretKeyBytes = new Uint8Array(raw);
          if (!this.apiKey) {
            const pub = this.secretKeyBytes.slice(32);
            this.apiKey = Buffer.from(pub).toString('base64');
          }
        } else if (raw.length > 0) {
          throw new Error('apiSecret (base64) must decode to 32-byte seed or 64-byte secretKey');
        }
      }
    } catch (e) {
      throw new Error('Failed to parse ED25519 keys: ' + e.message);
    }

    this.client = axios.create({
      baseURL: this.baseURL,
      timeout: options.timeout || 30000,
      ...options.config,
    });
  }

  buildQueryString(params) {
    const keys = Object.keys(params || {}).filter((k) => params[k] !== undefined && params[k] !== null);
    keys.sort();
    return keys.map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]))}`).join('&');
  }

  // ED25519 签名，基于 instruction + 排序后的参数 + timestamp/window
  defaultSignRequest({ instruction, params, data, isBatchOrders, timestamp, windowMs }) {
    const windowToUse = typeof windowMs === 'number' ? windowMs : this.defaultWindowMs;
    let signingStr = '';

    if (isBatchOrders && Array.isArray(data)) {
      const perOrder = data.map((o) => {
        const qs = this.buildQueryString(o);
        return `instruction=${instruction}&${qs}`;
      }).join('&');
      signingStr = `${perOrder}&timestamp=${timestamp}&window=${windowToUse}`;
    } else {
      const qs = this.buildQueryString(params || data || {});
      const prefix = `instruction=${instruction}`;
      signingStr = qs ? `${prefix}&${qs}&timestamp=${timestamp}&window=${windowToUse}` : `${prefix}&timestamp=${timestamp}&window=${windowToUse}`;
    }

    const msgBytes = Buffer.from(signingStr);
    if (!this.secretKeyBytes || this.secretKeyBytes.length !== 64) {
      throw new Error('Invalid ed25519 secret key. Provide base64 32-byte seed or 64-byte secretKey');
    }
    const sig = nacl.sign.detached(new Uint8Array(msgBytes), this.secretKeyBytes);
    const signatureBase64 = Buffer.from(sig).toString('base64');

    return {
      'X-API-KEY': this.apiKey,
      'X-SIGNATURE': signatureBase64,
      'X-TIMESTAMP': String(timestamp),
      'X-WINDOW': String(windowToUse),
    };
  }

  instructionFor(method, path) {
    const m = method.toUpperCase();
    switch (`${m} ${path}`) {
      case 'GET /api/v1/account':
        return 'accountQuery';
      case 'GET /api/v1/capital':
        return 'balanceQuery';
      case 'GET /api/v1/order':
        return 'orderQuery';
      case 'GET /api/v1/orders':
        return 'orderQueryAll';
      case 'POST /api/v1/order':
        return 'orderExecute';
      case 'POST /api/v1/orders':
        return 'orderExecute';
      case 'DELETE /api/v1/order':
        return 'orderCancel';
      case 'DELETE /api/v1/orders':
        return 'orderCancelAll';
      case 'GET /api/v1/trades/history':
        return 'fillHistoryQueryAll';
      case 'GET /api/v1/position':
        return 'positionQuery';
      default:
        return undefined;
    }
  }

  async _request(method, path, { params, data, isPrivate } = {}) {
    const urlPath = path;
    const search = params ? new URLSearchParams(params).toString() : '';
    const pathWithQuery = search ? `${urlPath}?${search}` : urlPath;

    const headers = {};
    if (isPrivate) {
      if (!this.apiKey || !this.apiSecretBase64) {
        throw new Error('Private endpoint requires apiKey and apiSecret (base64 ed25519 secret key)');
      }
      const timestamp = Date.now();
      const instruction = this.instructionFor(method, path);
      const isBatchOrders = method.toUpperCase() === 'POST' && path === '/api/v1/orders';
      const signedHeaders = this.signRequest({ instruction, params, data, isBatchOrders, timestamp, windowMs: this.defaultWindowMs });
      Object.assign(headers, signedHeaders);
    }

    const resp = await this.client.request({
      url: pathWithQuery,
      method,
      headers,
      data,
    });
    return resp.data;
  }

  // Public Endpoints
  getMarkets(params) {
    return this._request('GET', '/api/v1/markets', { params });
  }

  getMarket(symbol) {
    return this._request('GET', '/api/v1/market', { params: { symbol } });
  }

  getTicker(symbol) {
    return this._request('GET', '/api/v1/ticker', { params: { symbol } });
  }

  getTickers() {
    return this._request('GET', '/api/v1/tickers');
  }

  getDepth(symbol, limit) {
    const params = { symbol };
    if (limit) params.limit = limit;
    return this._request('GET', '/api/v1/depth', { params });
  }

  getKlines(symbol, interval, options = {}) {
    const params = { symbol, interval, ...options };
    return this._request('GET', '/api/v1/klines', { params });
  }

  getRecentTrades(symbol, limit) {
    const params = { symbol };
    if (limit) params.limit = limit;
    return this._request('GET', '/api/v1/trades', { params });
  }

  // Authenticated Endpoints (Spot & Perp common)
  getAccount() {
    return this._request('GET', '/api/v1/account', { isPrivate: true });
  }

  getBalances() {
    return this._request('GET', '/api/v1/capital', { isPrivate: true });
  }

  getOpenOrders(params = {}) {
    return this._request('GET', '/api/v1/orders', { params, isPrivate: true });
  }

  getOrder(symbol, orderId, clientId) {
    const params = { symbol, orderId, clientId };
    return this._request('GET', '/api/v1/order', { params, isPrivate: true });
  }

  placeOrder({ symbol, side, orderType, quantity, price, timeInForce, clientId, reduceOnly, ...rest }) {
    const data = {
      symbol,
      side,
      orderType,
      quantity,
      price,
      timeInForce,
      clientId,
      reduceOnly,
      ...rest,
    };
    return this._request('POST', '/api/v1/order', { data, isPrivate: true });
  }

  placeOrders(orders) {
    return this._request('POST', '/api/v1/orders', { data: orders, isPrivate: true });
  }

  cancelOrder(symbol, orderId, clientId) {
    const data = { symbol, orderId, clientId };
    return this._request('DELETE', '/api/v1/order', { data, isPrivate: true });
  }

  cancelOpenOrders(symbol) {
    const data = { symbol };
    return this._request('DELETE', '/api/v1/orders', { data, isPrivate: true });
  }

  getFillHistory(params = {}) {
    return this._request('GET', '/api/v1/trades/history', { params, isPrivate: true });
  }

  // Futures/Perp
  getOpenPositions(params = {}) {
    return this._request('GET', '/api/v1/position', { params, isPrivate: true });
  }
}

module.exports = { BackpackRestClient };


