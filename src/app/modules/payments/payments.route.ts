import { Router, urlencoded } from 'express';
import { paymentControllers } from './payments.controller';
import { pamentValidations } from './payments.validation';
import validateRequest from '../../middlewares/validateRequest';
import auth from '../../middlewares/auth';
import { USER_ROLE } from '../../contants';

const router = Router();

router.get('/price', paymentControllers.getPremiumPricing);
router.get('/bkash/callback', paymentControllers.bkashCallbackHandler);
router.post(
  '/pay',
  validateRequest(pamentValidations.createPaymentSchema),
  auth(USER_ROLE.user,USER_ROLE.admin),
  paymentControllers.SSLPaymentHandler,
);
router.post(
  '/success/:transactionID/:paymentId',
  urlencoded({ extended: false }),
  paymentControllers.paymentSuccessHandler,
  // auth(USER_ROLE.user),
);
router.post(
  '/fail/:transactionID/:paymentId',
  urlencoded({ extended: false }),
  // auth(USER_ROLE.user),
  paymentControllers.paymentFailHandler,
);

router.post('/ipn/:transactionID/:paymentId', urlencoded({ extended: false }), paymentControllers.paymentNotificationHandler);
router.get('/status/:transactionID', auth(USER_ROLE.user, USER_ROLE.admin), paymentControllers.getPaymentStatus);

router.get(
  '/',
  auth(USER_ROLE.admin),
  paymentControllers.getAllPayments,
);
router.get(
  '/single-user',
  auth(USER_ROLE.user),
  paymentControllers.getAllPaymentsOfSingleUser,
);



export const paymentRoutes = router;
