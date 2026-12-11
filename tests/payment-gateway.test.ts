import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { requestGatewaySession, validateGatewayPayment } from '../src/app/modules/payments/sslcommerz.gateway';
import { SSLPaymentGateway, paymentResultUrl } from '../src/app/modules/payments/payments.utils';
import config from '../src/app/config';

const parameters = { store_id: 'test-store', store_passwd: 'test-secret', total_amount: '500', currency: 'BDT' };
const originalConfig = { ...config };
const checkoutUrl = 'https://sandbox.sslcommerz.com/EasyCheckOut/test';
let fetchSpy: ReturnType<typeof spyOn>;
let errorSpy: ReturnType<typeof spyOn>;

afterEach(() => {
  fetchSpy?.mockRestore();
  errorSpy?.mockRestore();
  Object.assign(config, originalConfig);
});

function mockResponse(response: Response) {
  fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValue(response);
  errorSpy = spyOn(console, 'error').mockImplementation(() => {});
}

describe('SSLCommerz checkout', () => {
  test('sends encoded parameters to the sandbox and returns a validated URL', async () => {
    mockResponse(Response.json({ status: 'SUCCESS', GatewayPageURL: checkoutUrl }));
    expect(await requestGatewaySession(parameters, false)).toBe(checkoutUrl);
    const [url, options] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://sandbox.sslcommerz.com/gwprocess/v4/api.php');
    expect(options.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(new URLSearchParams(options.body).get('store_passwd')).toBe('test-secret');
  });

  test('selects the live endpoint only when explicitly enabled', async () => {
    mockResponse(Response.json({ status: 'SUCCESS', GatewayPageURL: 'https://securepay.sslcommerz.com/checkout/test' }));
    await requestGatewaySession(parameters, true);
    expect(fetchSpy.mock.calls[0][0]).toBe('https://securepay.sslcommerz.com/gwprocess/v4/api.php');
  });

  test('reports rejected credentials without leaking them in logs', async () => {
    mockResponse(Response.json({ status: 'FAILED', failedreason: 'Invalid test-store test-secret' }));
    await expect(requestGatewaySession(parameters, false)).rejects.toMatchObject({ statusCode: 502 });
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('test-secret');
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('test-store');
  });

  test('rejects a successful response with no checkout URL', async () => {
    mockResponse(Response.json({ status: 'SUCCESS' }));
    await expect(requestGatewaySession(parameters, false)).rejects.toMatchObject({ statusCode: 502 });
  });

  test('rejects checkout redirects outside the payment provider', async () => {
    mockResponse(Response.json({ status: 'SUCCESS', GatewayPageURL: 'https://sslcommerz.com.example.org/checkout' }));
    await expect(requestGatewaySession(parameters, false)).rejects.toMatchObject({ statusCode: 502 });
  });

  test('turns upstream HTTP errors into a clear gateway failure', async () => {
    mockResponse(new Response('Unavailable', { status: 503 }));
    await expect(requestGatewaySession(parameters, false)).rejects.toMatchObject({ statusCode: 502 });
  });

  test('aborts a stalled gateway request before the function deadline', async () => {
    errorSpy = spyOn(console, 'error').mockImplementation(() => {});
    fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      options!.signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    }));
    await expect(requestGatewaySession(parameters, false, 10)).rejects.toMatchObject({ statusCode: 504 });
    expect(fetchSpy.mock.calls[0][1].signal.aborted).toBe(true);
  });

  test('builds working success, failure and cancellation callbacks', async () => {
    Object.assign(config, { store_id: 'test-store', store_passwd: 'test-secret', server_url: 'https://api.example.org/', client_url: 'https://app.example.org', is_live: 'false' });
    mockResponse(Response.json({ status: 'SUCCESS', GatewayPageURL: checkoutUrl }));
    const result = await SSLPaymentGateway(500, 'payment-id');
    const body = new URLSearchParams(fetchSpy.mock.calls[0][1].body);
    expect(body.get('success_url')).toBe(`https://api.example.org/api/v1/payments/success/${result.tranId}/payment-id`);
    expect(body.get('cancel_url')).toBe(body.get('fail_url'));
    expect(body.get('cancel_url')).not.toContain('localhost');
    expect(body.get('ipn_url')).toBe(`https://api.example.org/api/v1/payments/ipn/${result.tranId}/payment-id`);
  });

  test('keeps an existing API prefix and fails early when credentials are missing', async () => {
    Object.assign(config, { store_id: 'test-store', store_passwd: 'test-secret', server_url: 'https://api.example.org/api/v1/', client_url: 'https://app.example.org', is_live: 'false' });
    mockResponse(Response.json({ status: 'SUCCESS', GatewayPageURL: checkoutUrl }));
    await SSLPaymentGateway(500, 'payment-id');
    const body = new URLSearchParams(fetchSpy.mock.calls[0][1].body);
    expect(body.get('success_url')).not.toContain('/api/v1/api/v1');
    config.store_passwd = undefined;
    await expect(SSLPaymentGateway(500, 'payment-id')).rejects.toMatchObject({ statusCode: 503 });
    expect(fetchSpy.mock.calls).toHaveLength(1);
  });
});

const expected = { transactionId: 'checkout-123', amount: 500 };
const credentials = { storeId: 'test-store', storePassword: 'test-secret', isLive: false };
const verified = { status: 'VALID', tran_id: expected.transactionId, amount: '500.00', currency: 'BDT', risk_level: '0', store_id: credentials.storeId };

describe('SSLCommerz verification', () => {
  test.each(['VALID', 'VALIDATED'])('accepts %s only after server verification', async (status) => {
    mockResponse(Response.json({ ...verified, status }));
    await validateGatewayPayment('validation-123', expected, credentials);
    const [url, options] = fetchSpy.mock.calls[0];
    expect(options.method).toBe('GET');
    expect(new URL(url).pathname).toBe('/validator/api/validationserverAPI.php');
    expect(new URL(url).searchParams.get('val_id')).toBe('validation-123');
  });

  test.each([
    { status: 'INVALID' }, { tran_id: 'someone-else' }, { amount: '5.00' },
    { currency: 'USD' }, { risk_level: '1' }, { store_id: 'other-store' },
  ])('rejects mismatched, unverified or risky payments: %j', async (mismatch) => {
    mockResponse(Response.json({ ...verified, ...mismatch }));
    await expect(validateGatewayPayment('validation-123', expected, credentials)).rejects.toMatchObject({ statusCode: 400 });
  });

  test('does not contact the provider without a validation ID', async () => {
    mockResponse(Response.json(verified));
    await expect(validateGatewayPayment('', expected, credentials)).rejects.toMatchObject({ statusCode: 400 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test('bounds verification time', async () => {
    fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      options!.signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    }));
    await expect(validateGatewayPayment('validation-123', expected, credentials, 10)).rejects.toMatchObject({ statusCode: 504 });
  });
});

describe('production return URLs', () => {
  test('builds success/failure URLs without duplicate slashes', () => {
    Object.assign(config, { NODE_ENV: 'production', client_url: 'https://help-tech-client.vercel.app/' });
    expect(paymentResultUrl('success', 'abc')).toBe('https://help-tech-client.vercel.app/pricing/payment-success/abc');
    expect(paymentResultUrl('fail', 'abc/def')).toBe('https://help-tech-client.vercel.app/pricing/payment-fail/abc%2Fdef');
  });

  test.each(['http://localhost:3000', 'https://localhost:3000', 'http://app.example.org'])('rejects unsafe production destination %s before checkout', async (clientUrl) => {
    Object.assign(config, { NODE_ENV: 'production', store_id: 'test-store', store_passwd: 'test-secret', server_url: 'https://api.example.org', client_url: clientUrl });
    mockResponse(Response.json({ status: 'SUCCESS', GatewayPageURL: checkoutUrl }));
    await expect(SSLPaymentGateway(500, 'payment-id')).rejects.toMatchObject({ statusCode: 503 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
