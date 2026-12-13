import AppError from '../../errors/AppError';
import { request as httpsRequest } from 'node:https';

export interface ExpectedPayment {
  transactionId: string;
  amount: number;
}

export const GATEWAY_TIMEOUT_MS = 30_000;

export async function requestGatewaySession(
  parameters: Record<string, string>,
  isLive: boolean,
  timeoutMs = GATEWAY_TIMEOUT_MS,
): Promise<string> {
  const origin = isLive
    ? 'https://securepay.sslcommerz.com'
    : 'https://sandbox.sslcommerz.com';
  const endpoint = new URL(`${origin}/gwprocess/v4/api.php`);
  const body = new URLSearchParams(parameters).toString();
  let request: ReturnType<typeof httpsRequest> | undefined;
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const startedAt = Date.now();
  let failureStage = 'network';
  let upstreamStatus: number | undefined;

  try {
    const result = await new Promise<any>((resolve, reject) => {
      request = httpsRequest(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body),
        },
      }, (response) => {
        upstreamStatus = response.statusCode;
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer | string) => chunks.push(Buffer.from(chunk)));
        response.on('error', reject);
        response.on('end', () => {
          if (response.statusCode && (response.statusCode < 200 || response.statusCode >= 300)) {
            failureStage = 'http_error';
            reject(new AppError(502, 'The payment provider is unavailable. Please try again later.'));
            return;
          }
          try {
            failureStage = 'invalid_response';
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch {
            reject(new AppError(502, 'The payment provider returned an invalid response.'));
          }
        });
      });

      timer = setTimeout(() => {
        timedOut = true;
        request?.destroy(new Error('SSLCommerz request timed out'));
      }, timeoutMs);
      request.on('error', reject);
      request.end(body);
    });

    if (result.status !== 'SUCCESS' || typeof result.GatewayPageURL !== 'string') {
      // Log only the gateway's reason, never credentials or the request payload.
      let reason = String(result.failedreason || 'Missing checkout URL');
      for (const secret of [parameters.store_id, parameters.store_passwd]) {
        if (secret) reason = reason.split(secret).join('[redacted]');
      }
      console.error('[payment] SSLCommerz rejected checkout:', reason.slice(0, 300));
      failureStage = 'rejected';
      throw new AppError(502, 'The payment provider could not start checkout. Please contact support.');
    }

    const checkoutUrl = new URL(result.GatewayPageURL);
    if (checkoutUrl.protocol !== 'https:' || !checkoutUrl.hostname.endsWith('.sslcommerz.com')) {
      failureStage = 'invalid_checkout_url';
      throw new AppError(502, 'The payment provider returned an invalid checkout URL.');
    }

    return checkoutUrl.href;
  } catch (error) {
    const candidate = error as { code?: unknown; cause?: { code?: unknown } };
    const causeCode = candidate?.code ?? candidate?.cause?.code;
    console.error('[payment] SSLCommerz request failed', {
      elapsedMs: Date.now() - startedAt,
      timedOut,
      stage: failureStage,
      upstreamStatus,
      networkCode: typeof causeCode === 'string' ? causeCode : undefined,
    });
    if (timedOut) {
      throw new AppError(504, 'The payment provider took too long to respond. Please try again later.');
    }
    if (error instanceof AppError) throw error;
    if (typeof causeCode === 'string' && ['ETIMEDOUT', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'ECONNREFUSED'].includes(causeCode)) {
      throw new AppError(502, 'SSLCommerz is currently unreachable. Choose bKash or try again later.');
    }
    throw new AppError(502, 'The payment provider could not be reached. Please try again later.');
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function validateGatewayPayment(
  validationId: string,
  expected: ExpectedPayment,
  credentials: { storeId: string; storePassword: string; isLive: boolean },
  timeoutMs = GATEWAY_TIMEOUT_MS,
): Promise<void> {
  if (!validationId) throw new AppError(400, 'Payment validation ID is required.');
  const origin = credentials.isLive ? 'https://securepay.sslcommerz.com' : 'https://sandbox.sslcommerz.com';
  const query = new URLSearchParams({
    val_id: validationId,
    store_id: credentials.storeId,
    store_passwd: credentials.storePassword,
    v: '1',
    format: 'json',
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${origin}/validator/api/validationserverAPI.php?${query}`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!response.ok) throw new AppError(502, 'Payment verification is temporarily unavailable.');
    const payment = await response.json();
    const amount = Number(payment.currency_amount ?? payment.amount);
    if (
      !['VALID', 'VALIDATED'].includes(payment.status) ||
      payment.tran_id !== expected.transactionId ||
      !Number.isFinite(amount) ||
      Math.round(amount * 100) !== Math.round(expected.amount * 100) ||
      (payment.currency_type ?? payment.currency) !== 'BDT' ||
      String(payment.risk_level) !== '0' ||
      (payment.store_id && payment.store_id !== credentials.storeId)
    ) {
      throw new AppError(400, 'The payment could not be verified. Please contact support.');
    }
  } catch (error) {
    if (controller.signal.aborted) throw new AppError(504, 'Payment verification took too long.');
    if (error instanceof AppError) throw error;
    throw new AppError(502, 'Payment verification is temporarily unavailable.');
  } finally {
    clearTimeout(timer);
  }
}
