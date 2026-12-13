import httpStatus from 'http-status';
import catchAsync from '../../utils/catchAsync';
import sendResponse from '../../utils/sendResponse';

import { paymentServices } from './payments.service';
import { paymentResultUrl } from './payments.utils';


const SSLPaymentHandler = catchAsync(async (req, res) => {
  const paymentData = { userId: req.user.userId };
  if (req.body.provider === 'BKASH') {
    const result = await paymentServices.bkashPayment(paymentData);
    res.status(200).json({ success: true, data: result });
    return;
  }
  await paymentServices.SSLPayment({ ...paymentData, customerPhone: req.body.customerPhone }, res);
});

const getPremiumPricing = catchAsync(async (_req, res) => {
  res.status(200).json({ success: true, data: paymentServices.getPremiumPricing() });
});

const bkashCallbackHandler = catchAsync(async (req, res) => {
  let result: { status: 'PAID' | 'FAILED' | 'PENDING'; transactionId: string };
  try {
    result = await paymentServices.bkashCallback(
      typeof req.query.paymentID === 'string' ? req.query.paymentID : typeof req.query.paymentId === 'string' ? req.query.paymentId : undefined,
      typeof req.query.status === 'string' ? req.query.status : undefined,
    );
  } catch (error) {
    console.error('[payment] bKash callback verification failed:', error instanceof Error ? error.message : 'Unknown error');
    result = { status: 'FAILED', transactionId: '' };
  }
  const resultPage = result.status === 'FAILED' ? 'fail' : 'success';
  res.redirect(303, paymentResultUrl(resultPage, result.transactionId || 'unknown'));
});

const paymentSuccessHandler = catchAsync(async (req, res) => {
  const transectionId = req.params.transactionID;
  const paymentId = req.params.paymentId;

  try {
    await paymentServices.paymentSuccess(paymentId, transectionId, req.body?.val_id);
  } catch (error) {
    // The return page checks the saved status and shows pending, never false success.
    console.error('[payment] Return verification failed:', error instanceof Error ? error.message : 'Unknown error');
  }
  res.redirect(303, paymentResultUrl('success', transectionId));
});

const paymentFailHandler = catchAsync(async (req, res) => {
  const transectionId = req.params.transactionID;
  const paymentId = req.params.paymentId;
  const status = await paymentServices.paymentFail(paymentId, transectionId);
  res.redirect(303, paymentResultUrl(status === 'PAID' ? 'success' : 'fail', transectionId));
});

const paymentNotificationHandler = catchAsync(async (req, res) => {
  if (req.body?.status === 'VALID' || req.body?.status === 'VALIDATED') {
    await paymentServices.paymentSuccess(req.params.paymentId, req.params.transactionID, req.body.val_id);
  }
  res.status(200).json({ received: true });
});

const getPaymentStatus = catchAsync(async (req, res) => {
  const data = await paymentServices.getPaymentStatus(req.user.userId, req.params.transactionID);
  res.status(200).json({ success: true, data });
});

const getAllPayments = catchAsync(async (req, res) => {
  const result = await paymentServices.getAllPayments(req.query);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'All payments are retrieved successfully',
    meta: result.meta,
    data: result.data,
  });
});

const getAllPaymentsOfSingleUser = catchAsync(async (req, res) => {
  const userId = req.user.userId
  const result = await paymentServices.getAllPaymentsOfSingleUser(userId,req.query);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'All payments of single  user are retrieved successfully',
    meta: result.meta,
    data: result.data,
  });
});

export const paymentControllers = {
  SSLPaymentHandler,
  getPremiumPricing,
  bkashCallbackHandler,
  paymentSuccessHandler,
  paymentFailHandler,
  paymentNotificationHandler,
  getPaymentStatus,
  getAllPayments,
  getAllPaymentsOfSingleUser
};
