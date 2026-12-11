import AppError from '../../errors/AppError';

export interface ExpectedPayment {
  transactionId: string;
  amount: number;
}

export const GATEWAY_TIMEOUT_MS = 20_000;

export async function requestGatewaySession(
  parameters: Record<string, string>,
  isLive: boolean,
  timeoutMs = GATEWAY_TIMEOUT_MS,
): Promise<string> {
  const origin = isLive
    ? 'https://securepay.sslcommerz.com'
    : 'https://sandbox.sslcommerz.com';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  try {
    const response = await fetch(`${origin}/gwprocess/v4/api.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(parameters).toString(),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new AppError(502, 'The payment provider is unavailable. Please try again later.');
    }

    const result = await response.json();
    if (result.status !== 'SUCCESS' || typeof result.GatewayPageURL !== 'string') {
      // Log only the gateway's reason, never credentials or the request payload.
      let reason = String(result.failedreason || 'Missing checkout URL');
      for (const secret of [parameters.store_id, parameters.store_passwd]) {
        if (secret) reason = reason.split(secret).join('[redacted]');
      }
      console.error('[payment] SSLCommerz rejected checkout:', reason.slice(0, 300));
      throw new AppError(502, 'The payment provider could not start checkout. Please contact support.');
    }

    const checkoutUrl = new URL(result.GatewayPageURL);
    if (checkoutUrl.protocol !== 'https:' || !checkoutUrl.hostname.endsWith('.sslcommerz.com')) {
      throw new AppError(502, 'The payment provider returned an invalid checkout URL.');
    }

    return checkoutUrl.href;
  } catch (error) {
    console.error('[payment] SSLCommerz request failed', {
      elapsedMs: Date.now() - startedAt,
      timedOut: controller.signal.aborted,
    });
    if (controller.signal.aborted) {
      throw new AppError(504, 'The payment provider took too long to respond. Please try again later.');
    }
    if (error instanceof AppError) throw error;
    throw new AppError(502, 'The payment provider could not be reached. Please try again later.');
  } finally {
    clearTimeout(timer);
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
