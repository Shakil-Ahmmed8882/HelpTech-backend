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

const SSLPayment = async (
  payload: { userId: string; amount: number },
  res: Response,
) => {
  try {
    if (payload.amount !== PREMIUM_PRICE_BDT) {
      throw new AppError(400, 'The Premium membership price is 500 BDT.');
    }
    const paymentData = {
      user: payload.userId,
      transactionID: '',
      amount: payload.amount,
    };

    // Allocate the callback id now, but don't leave an unpaid history row behind
    // when the gateway rejects or times out during checkout initialization.
    const result = new Payment(paymentData);

    const checkout = await SSLPaymentGateway(
      payload.amount,
      result._id.toString(),
    );

    result.checkoutTransactionID = checkout.tranId;
    await result.save();
    res.send(checkout);
  } catch (error: any) {
    console.error('[payment] Checkout failed:', error.message);
    throw error;
  }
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
  const payment = await Payment.findOne({
    user: userId,
    $or: [{ checkoutTransactionID: transactionId }, { transactionID: transactionId }],
  }).lean();
  if (!payment) throw new AppError(httpStatus.NOT_FOUND, 'Payment not found for this account.');
  return { transactionId, status: payment.status ?? (payment.transactionID ? 'PAID' : 'PENDING') };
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
  getAllPayments,
  getAllPaymentsOfSingleUser
};
