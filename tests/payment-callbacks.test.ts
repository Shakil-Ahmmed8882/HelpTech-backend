import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import express from 'express';
import mongoose from 'mongoose';
import config from '../src/app/config';
import { Payment } from '../src/app/modules/payments/payments.model';
import { User } from '../src/app/modules/User/user.model';
import { paymentServices } from '../src/app/modules/payments/payments.service';
import { paymentRoutes } from '../src/app/modules/payments/payments.route';

const originalConfig = { ...config };
const paymentId = '507f1f77bcf86cd799439011';
const transactionId = 'checkout-123';
const record = { _id: paymentId, user: 'user-123', amount: 500, checkoutTransactionID: transactionId, status: 'PENDING' };
const spies: ReturnType<typeof spyOn>[] = [];
const track = (spy: ReturnType<typeof spyOn>) => { spies.push(spy); return spy; };
beforeEach(() => Object.assign(config, { store_id: 'test-store', store_passwd: 'test-secret', is_live: 'false', client_url: 'https://help-tech-client.vercel.app/' }));
afterEach(() => {
  for (const spy of spies.reverse()) spy.mockRestore();
  spies.length = 0;
  Object.assign(config, originalConfig);
});

function mockRecord(value: unknown = record) {
  return track(spyOn(Payment, 'findOne').mockReturnValue({ lean: async () => value } as any));
}

describe('payment state changes', () => {
  test('a spoofed success never starts a transaction or grants premium', async () => {
    mockRecord();
    track(spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ status: 'INVALID' })));
    const session = track(spyOn(mongoose, 'startSession'));
    const upgrade = track(spyOn(User, 'findByIdAndUpdate'));
    await expect(paymentServices.paymentSuccess(paymentId, transactionId, 'fake')).rejects.toMatchObject({ statusCode: 400 });
    expect(session).not.toHaveBeenCalled();
    expect(upgrade).not.toHaveBeenCalled();
  });

  test('verified success saves payment and premium in the same transaction', async () => {
    mockRecord();
    track(spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ status: 'VALID', tran_id: transactionId, amount: '500.00', currency: 'BDT', risk_level: '0' })));
    let closed = false;
    const session = { withTransaction: async (work: () => Promise<void>) => work(), endSession: async () => { closed = true; } };
    track(spyOn(mongoose, 'startSession').mockResolvedValue(session as any));
    const update = track(spyOn(Payment, 'findOneAndUpdate').mockResolvedValue(record as any));
    const upgrade = track(spyOn(User, 'findByIdAndUpdate').mockResolvedValue({ _id: record.user } as any));
    await paymentServices.paymentSuccess(paymentId, transactionId, 'valid');
    expect(update.mock.calls[0][0]).toEqual({ _id: paymentId, checkoutTransactionID: transactionId, status: { $ne: 'PAID' } });
    expect(update.mock.calls[0][1]).toEqual({ status: 'PAID', transactionID: transactionId });
    expect(update.mock.calls[0][2].session).toBe(session);
    expect(upgrade.mock.calls[0]).toEqual([record.user, { isPremiumUser: true }, { new: true, session }]);
    expect(closed).toBe(true);
  });

  test('duplicate success/IPN does not grant access twice', async () => {
    mockRecord({ ...record, status: 'PAID' });
    const gateway = track(spyOn(globalThis, 'fetch'));
    const session = track(spyOn(mongoose, 'startSession'));
    await paymentServices.paymentSuccess(paymentId, transactionId, 'valid');
    expect(gateway).not.toHaveBeenCalled();
    expect(session).not.toHaveBeenCalled();
  });

  test('a late failure cannot remove an already paid payment', async () => {
    mockRecord({ ...record, status: 'PAID' });
    const update = track(spyOn(Payment, 'updateOne').mockResolvedValue({ modifiedCount: 0 } as any));
    expect(await paymentServices.paymentFail(paymentId, transactionId)).toBe('PAID');
    expect(update.mock.calls[0][0]).toEqual({ _id: paymentId, checkoutTransactionID: transactionId, status: 'PENDING' });
    expect(update.mock.calls[0][1]).toEqual({ status: 'FAILED' });
  });

  test('status lookup is restricted to the signed-in account', async () => {
    const lookup = mockRecord();
    expect(await paymentServices.getPaymentStatus(record.user, transactionId)).toEqual({ transactionId, status: 'PENDING' });
    expect(lookup.mock.calls[0][0]).toEqual({ user: record.user, $or: [{ checkoutTransactionID: transactionId }, { transactionID: transactionId }] });
  });

  test('missing payment cannot be reported as paid', async () => {
    mockRecord(null);
    await expect(paymentServices.getPaymentStatus(record.user, transactionId)).rejects.toMatchObject({ statusCode: 404 });
  });
});

async function callback(path: string, body: Record<string, string>) {
  const app = express();
  app.use('/payments', paymentRoutes);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const port = (server.address() as { port: number }).port;
  try {
    return await fetch(`http://127.0.0.1:${port}/payments/${path}/${transactionId}/${paymentId}`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body), redirect: 'manual',
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

describe('provider HTTP callbacks', () => {
  test('parses provider form data and returns success using 303 GET redirect', async () => {
    const success = track(spyOn(paymentServices, 'paymentSuccess').mockResolvedValue(undefined));
    const result = await callback('success', { val_id: 'provider-validation' });
    expect(success.mock.calls[0]).toEqual([paymentId, transactionId, 'provider-validation']);
    expect(result.status).toBe(303);
    expect(result.headers.get('location')).toBe(`https://help-tech-client.vercel.app/pricing/payment-success/${transactionId}`);
  });

  test('verification errors still return the browser to the status-checking page', async () => {
    track(spyOn(paymentServices, 'paymentSuccess').mockRejectedValue(new Error('provider unavailable')));
    track(spyOn(console, 'error').mockImplementation(() => {}));
    const result = await callback('success', { val_id: 'provider-validation' });
    expect(result.status).toBe(303);
    expect(result.headers.get('location')).toContain('/pricing/payment-success/');
  });

  test.each(['FAILED', 'PAID'] as const)('failure/cancel redirect respects stored %s status', async (status) => {
    track(spyOn(paymentServices, 'paymentFail').mockResolvedValue(status));
    const result = await callback('fail', {});
    expect(result.status).toBe(303);
    expect(result.headers.get('location')).toBe(`https://help-tech-client.vercel.app/pricing/payment-${status === 'PAID' ? 'success' : 'fail'}/${transactionId}`);
  });

  test('IPN verifies the payment without redirecting the provider', async () => {
    const success = track(spyOn(paymentServices, 'paymentSuccess').mockResolvedValue(undefined));
    const result = await callback('ipn', { status: 'VALID', val_id: 'provider-validation' });
    expect(success.mock.calls[0]).toEqual([paymentId, transactionId, 'provider-validation']);
    expect(result.status).toBe(200);
    expect(result.headers.get('location')).toBeNull();
  });
});
