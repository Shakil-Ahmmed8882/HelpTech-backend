import { Response } from 'express';
import { filterPaymentsBySearchTerm, SSLPaymentGateway } from './payments.utils';
import { Payment } from './payments.model';
import config from '../../config';
import QueryBuilder from '../../builder/QueryBuilder';
import { User } from '../User/user.model';
import mongoose from 'mongoose';
import AppError from '../../errors/AppError';
import httpStatus from 'http-status';
import { validateGatewayPayment } from './sslcommerz.gateway';
import { PREMIUM_PRICE_BDT } from './payments.constant';
import { createBkashPayment, executeBkashPayment, isBkashSandbox } from './bkash.gateway';

const getPremiumPrice = () => {
  const amount = PREMIUM_PRICE_BDT;
  if (!Number.isFinite(amount) || amount < 10 || amount > 500_000 || Math.round(amount * 100) !== amount * 100) {
    throw new AppError(503, 'Premium pricing must be between 10 and 500000 BDT with at most two decimal places.');
  }
  return amount;
};

const getPremiumPricing = () => ({ amount: getPremiumPrice(), currency: 'BDT', bkashSandbox: isBkashSandbox() });

const SSLPayment = async (
  payload: { userId: string; customerPhone: string },
  res: Response,
) => {
  try {
    const amount = getPremiumPrice();
    const user = await User.findById(payload.userId).select('username email').lean().exec() as { username: string; email: string } | null;
    if (!user) throw new AppError(404, 'User not found.');
    const paymentData = {
      user: payload.userId,
      transactionID: '',
      amount,
      provider: 'SSLCOMMERZ' as const,
    };

    // Allocate the callback id now, but don't leave an unpaid history row behind
    // when the gateway rejects or times out during checkout initialization.
    const result = new Payment(paymentData);

    const checkout = await SSLPaymentGateway(
      amount,
      result._id.toString(),
      { name: user.username || 'HelpTech member', email: user.email, phone: payload.customerPhone },
    );

    result.checkoutTransactionID = checkout.tranId;
    await result.save();
    res.send(checkout);
  } catch (error: any) {
    console.error('[payment] Checkout failed:', error.message);
    throw error;
  }
};

const bkashPayment = async (payload: { userId: string }) => {
  const amount = getPremiumPrice();
  const user = await User.findById(payload.userId).select('_id').lean().exec() as { _id: mongoose.Types.ObjectId } | null;
  if (!user) throw new AppError(404, 'User not found.');
  const payment = await Payment.create({
    user: payload.userId,
    amount,
    provider: 'BKASH',
    transactionID: '',
    checkoutTransactionID: new mongoose.Types.ObjectId().toString(),
    status: 'PENDING',
  });
  try {
    const checkout = await createBkashPayment({
      amount,
      invoice: payment.checkoutTransactionID!,
      payerReference: user._id.toString(),
    });
    payment.providerPaymentId = checkout.paymentId;
    await payment.save();
    return { url: checkout.redirectUrl, tranId: payment.checkoutTransactionID, provider: 'BKASH' as const, bkashSandbox: isBkashSandbox() };
  } catch (error) {
    await Payment.updateOne({ _id: payment._id, status: 'PENDING' }, { status: 'FAILED' });
    throw error;
  }
};

const bkashCallback = async (providerPaymentId: string | undefined, providerStatus: string | undefined) => {
  if (!providerPaymentId) return { status: 'FAILED' as const, transactionId: '' };
  const payment = await Payment.findOne({ provider: 'BKASH', providerPaymentId }).lean();
  if (!payment) return { status: 'FAILED' as const, transactionId: '' };
  if (payment.status === 'PAID') return { status: 'PAID' as const, transactionId: payment.checkoutTransactionID ?? '' };
  if (providerStatus && providerStatus.toLowerCase() !== 'success') {
    await Payment.updateOne({ _id: payment._id, status: 'PENDING' }, { status: 'FAILED' });
    return { status: 'FAILED' as const, transactionId: payment.checkoutTransactionID ?? '' };
  }

  let result: Awaited<ReturnType<typeof executeBkashPayment>>;
  try {
    result = await executeBkashPayment(providerPaymentId);
  } catch (error) {
    console.error('[payment] bKash payment execution could not be confirmed:', error instanceof Error ? error.message : 'Unknown error');
    return { status: 'PENDING' as const, transactionId: payment.checkoutTransactionID ?? '' };
  }
  if (!result.success) {
    await Payment.updateOne({ _id: payment._id, status: 'PENDING' }, { status: 'FAILED' });
    return { status: 'FAILED' as const, transactionId: payment.checkoutTransactionID ?? '' };
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const updated = await Payment.findOneAndUpdate(
        { _id: payment._id, status: 'PENDING' },
        { status: 'PAID', transactionID: result.transactionId ?? payment.checkoutTransactionID },
        { new: true, session },
      );
      if (!updated) return;
      const user = await User.findByIdAndUpdate(payment.user, { isPremiumUser: true }, { new: true, session });
      if (!user) throw new AppError(404, 'User not found.');
    });
  } finally {
    await session.endSession();
  }
  return { status: 'PAID' as const, transactionId: payment.checkoutTransactionID ?? '' };
};

const paymentSuccess = async (
  paymentId: string,
  tranId: string,
  validationId: string,
) => {
  if (!mongoose.isValidObjectId(paymentId) || !tranId || !validationId) {
    throw new AppError(400, 'Invalid payment callback.');
  }
  const payment = await Payment.findOne({ _id: paymentId, checkoutTransactionID: tranId }).lean();
  if (!payment) throw new AppError(404, 'Payment record not found.');
  if (payment.status === 'PAID') return; // Duplicate browser/IPN notifications are harmless.
  if (!config.store_id || !config.store_passwd) throw new AppError(503, 'Payments are not configured.');

  // Verify with the provider before opening the database transaction or granting access.
  await validateGatewayPayment(validationId, { transactionId: tranId, amount: payment.amount }, {
    storeId: config.store_id,
    storePassword: config.store_passwd,
    isLive: config.is_live === 'true',
  });
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const updated = await Payment.findOneAndUpdate(
        { _id: paymentId, checkoutTransactionID: tranId, status: { $ne: 'PAID' } },
        { status: 'PAID', transactionID: tranId },
        { new: true, runValidators: true, session },
      );
      if (!updated) return;
      const user = await User.findByIdAndUpdate(payment.user, { isPremiumUser: true }, { new: true, session });
      if (!user) throw new AppError(404, 'User not found.');
    });
  } finally {
    await session.endSession();
  }
};

const paymentFail = async (
  paymentId: string,
  tranId: string,
) => {
  if (!mongoose.isValidObjectId(paymentId) || !tranId) throw new AppError(400, 'Invalid payment callback.');
  // Never delete a completed payment if a delayed failure/cancel callback arrives.
  await Payment.updateOne(
    { _id: paymentId, checkoutTransactionID: tranId, status: 'PENDING' },
    { status: 'FAILED' },
  );
  const payment = await Payment.findOne({ _id: paymentId, checkoutTransactionID: tranId }).lean();
  return payment?.status === 'PAID' ? 'PAID' : 'FAILED';
};

const getPaymentStatus = async (userId: string, transactionId: string) => {
  let payment = await Payment.findOne({
    user: userId,
    $or: [{ checkoutTransactionID: transactionId }, { transactionID: transactionId }],
  }).lean();
  if (!payment) throw new AppError(httpStatus.NOT_FOUND, 'Payment not found for this account.');
  let status = payment.status ?? (payment.transactionID ? 'PAID' : 'PENDING');
  if (payment.provider === 'BKASH' && payment.status === 'PENDING' && payment.providerPaymentId) {
    try {
      const result = await bkashCallback(payment.providerPaymentId, 'success');
      status = result.status;
    } catch {
      // Keep a temporary provider outage pending; a later status check can retry.
    }
  }
  return { transactionId, status };
};

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getMatchingUserIds = async (searchTerm: string) => {
  const searchExpression = new RegExp(escapeRegExp(searchTerm), 'i');
  const users = await User.find({
    $or: [{ username: searchExpression }, { email: searchExpression }],
  }).select('_id');

  return users.map((user) => user._id.toString());
};

const getAllPayments = async (query: Record<string, unknown>) => {
  const searchTerm = typeof query.searchTerm === 'string' ? query.searchTerm.trim() : '';
  const paymentFilters = { ...query };

  if (searchTerm) {
    paymentFilters.user = { $in: await getMatchingUserIds(searchTerm) };
  }

  const paymentQuery = new QueryBuilder(Payment.find({ transactionID: { $nin: ['', null] } }), paymentFilters)
    .filter()
    .sort()
    .paginate()
    .fields();

  const result = await paymentQuery.modelQuery.populate('user');
  const filteredResults = searchTerm ? filterPaymentsBySearchTerm(result, searchTerm) : result;
  const metaData = await paymentQuery.countTotal();

  return {
    meta: metaData,
    data: filteredResults,
  };
};

const getAllPaymentsOfSingleUser = async (userId: string, query: Record<string, unknown>) => {
  const searchTerm = typeof query.searchTerm === 'string' ? query.searchTerm.trim() : '';
  const paymentFilters = { ...query };

  if (searchTerm) {
    const matchingUserIds = await getMatchingUserIds(searchTerm);
    paymentFilters.user = matchingUserIds.includes(userId.toString()) ? userId.toString() : { $in: [] };
  } else {
    paymentFilters.user = userId.toString();
  }

  const paymentQuery = new QueryBuilder(Payment.find({ transactionID: { $nin: ['', null] } }), paymentFilters)
    .filter()
    .sort()
    .paginate()
    .fields();

  const result = await paymentQuery.modelQuery.populate('user');
  const filteredResults = searchTerm ? filterPaymentsBySearchTerm(result, searchTerm) : result;
  const metaData = await paymentQuery.countTotal();

  return {
    meta: metaData,
    data: filteredResults,
  };
};

export const paymentServices = {
  paymentSuccess,
  paymentFail,
  SSLPayment,
  getPaymentStatus,
  getPremiumPricing,
  bkashPayment,
  bkashCallback,
  getAllPayments,
  getAllPaymentsOfSingleUser
};
