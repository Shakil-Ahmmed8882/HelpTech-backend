import config from '../../config';
import AppError from '../../errors/AppError';

const REQUEST_TIMEOUT_MS = 8_000;
const HOUR_MS = 60 * 60 * 1000;

type BkashToken = { idToken: string; refreshToken: string; expiresAt: number };
let token: BkashToken | undefined;
let tokenRequest: Promise<string> | undefined;
let refreshWindowStartedAt = 0;
let refreshCount = 0;

function requireConfig() {
  const { bkash_base_url, bkash_username, bkash_password, bkash_app_key, bkash_app_secret } = config;
  if (!bkash_base_url || !bkash_username || !bkash_password || !bkash_app_key || !bkash_app_secret) {
    throw new AppError(503, 'bKash is not configured.');
  }
  return { baseUrl: bkash_base_url.replace(/\/+$/, ''), username: bkash_username, password: bkash_password, appKey: bkash_app_key, appSecret: bkash_app_secret };
}

async function providerFetch(path: string, init: RequestInit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${requireConfig().baseUrl}${path}`, { ...init, signal: controller.signal });
    if (!response.ok) {
      const status = response.status;
      const message = status >= 500 ? 'bKash is temporarily unavailable. Try SSLCommerz or retry.' : 'bKash rejected the request. Check the configured credentials and try again.';
      throw new AppError(status >= 500 ? 503 : 502, message);
    }
    return response;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(503, controller.signal.aborted ? 'bKash timed out. Try SSLCommerz or retry.' : 'bKash is temporarily unavailable. Try SSLCommerz or retry.');
  } finally {
    clearTimeout(timer);
  }
}

async function authenticate(): Promise<string> {
  const credentials = requireConfig();
  const now = Date.now();
  if (token && token.expiresAt - now > 5 * 60 * 1000) return token.idToken;
  if (tokenRequest) return tokenRequest;

  tokenRequest = (async () => {
    let responseBody: Record<string, unknown>;
    if (token?.refreshToken && now - refreshWindowStartedAt < HOUR_MS && refreshCount < 2) {
      refreshCount += 1;
      responseBody = await (await providerFetch('/tokenized/checkout/token/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', username: credentials.username, password: credentials.password },
        body: JSON.stringify({ app_key: credentials.appKey, app_secret: credentials.appSecret, refresh_token: token.refreshToken }),
      })).json();
    } else {
      if (now - refreshWindowStartedAt >= HOUR_MS) {
        refreshWindowStartedAt = now;
        refreshCount = 0;
      }
      responseBody = await (await providerFetch('/tokenized/checkout/token/grant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', username: credentials.username, password: credentials.password },
        body: JSON.stringify({ app_key: credentials.appKey, app_secret: credentials.appSecret }),
      })).json();
    }
    const idToken = responseBody.id_token;
    const refresh = responseBody.refresh_token;
    if (typeof idToken !== 'string' || !idToken) throw new AppError(502, 'bKash did not return an access token.');
    token = { idToken, refreshToken: typeof refresh === 'string' ? refresh : token?.refreshToken ?? '', expiresAt: now + 55 * 60 * 1000 };
    return idToken;
  })();
  try {
    return await tokenRequest;
  } finally {
    tokenRequest = undefined;
  }
}

const checkoutHeaders = async () => ({
  'Content-Type': 'application/json',
  Accept: 'application/json',
  Authorization: await authenticate(),
  'X-APP-Key': requireConfig().appKey,
});

export async function createBkashPayment(input: { amount: number; invoice: string; payerReference: string }) {
  const callbackURL = config.bkash_callback_url;
  if (!callbackURL) throw new AppError(503, 'bKash callback URL is not configured.');
  try {
    const response = await providerFetch('/tokenized/checkout/create', {
      method: 'POST',
      headers: await checkoutHeaders(),
      body: JSON.stringify({
        mode: '0011',
        payerReference: input.payerReference,
        callbackURL,
        amount: input.amount.toFixed(2),
        currency: 'BDT',
        intent: 'sale',
        merchantInvoiceNumber: input.invoice,
      }),
    });
    const result = await response.json();
    if (typeof result.paymentID !== 'string' || typeof result.bkashURL !== 'string') {
      const reason = typeof result.statusMessage === 'string' ? result.statusMessage.slice(0, 180) : 'Missing checkout URL';
      console.error('[payment] bKash rejected checkout:', reason);
      throw new AppError(502, `bKash could not start checkout: ${reason}`);
    }
    const url = new URL(result.bkashURL);
    if (url.protocol !== 'https:' || !(url.hostname.endsWith('.bka.sh') || url.hostname.endsWith('.bkash.com'))) {
      throw new AppError(502, 'bKash returned an invalid checkout URL.');
    }
    return { paymentId: result.paymentID as string, redirectUrl: url.href };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(503, 'bKash could not start checkout. Try SSLCommerz or retry.');
  }
}

export async function executeBkashPayment(paymentId: string) {
  const response = await providerFetch('/tokenized/checkout/execute', {
    method: 'POST',
    headers: await checkoutHeaders(),
    body: JSON.stringify({ paymentID: paymentId }),
  });
  const result = await response.json();
  return {
    success: result.statusCode === '0000',
    transactionId: typeof result.trxID === 'string' ? result.trxID : undefined,
  };
}

export const isBkashSandbox = () => Boolean(config.bkash_base_url?.includes('sandbox'));
