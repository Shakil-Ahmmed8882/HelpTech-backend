import { Types } from 'mongoose';
import config from '../../config';
import AppError from '../../errors/AppError';
import { requestGatewaySession } from './sslcommerz.gateway';

function publicBaseUrl(value: string | undefined): string {
  if (!value) throw new AppError(503, 'Payment return URLs are not configured.');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AppError(503, 'Payment return URLs are invalid.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || (config.NODE_ENV === 'production' &&
    (url.protocol !== 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
    throw new AppError(503, 'Production payments require public HTTPS return URLs.');
  }
  return value.replace(/\/+$/, '');
}

export const paymentResultUrl = (result: 'success' | 'fail', transactionId: string) =>
  `${publicBaseUrl(config.client_url)}/pricing/payment-${result}/${encodeURIComponent(transactionId)}`;

export const SSLPaymentGateway = async (
  price: number,
  paymentId: string,
  customer: { name: string; email: string; phone: string } = { name: 'HelpTech member', email: 'customer@example.com', phone: '01711111111' },
) => {
  if (!config.store_id || !config.store_passwd || !config.server_url) {
    throw new AppError(503, 'Payments are not configured. Please contact support.');
  }
  const unique_tran_id = new Types.ObjectId().toString();
  const serverBase = publicBaseUrl(config.server_url);
  publicBaseUrl(config.client_url);
  const apiBase = serverBase.endsWith('/api/v1') ? serverBase : `${serverBase}/api/v1`;
  const failUrl = `${apiBase}/payments/fail/${unique_tran_id}/${paymentId}`;

  const data = {
    store_id: config.store_id,
    store_passwd: config.store_passwd,
    total_amount: String(price),
    currency: 'BDT',
    tran_id: unique_tran_id, // use unique tran_id for each api call
    success_url: `${apiBase}/payments/success/${unique_tran_id}/${paymentId}`,
    fail_url: failUrl,
    cancel_url: failUrl,
    ipn_url: `${apiBase}/payments/ipn/${unique_tran_id}/${paymentId}`,
    shipping_method: 'NO',
    num_of_item: '1',
    product_name: 'HelpTech Premium',
    product_category: 'Membership',
    product_profile: 'general',
    cus_name: customer.name,
    cus_email: customer.email,
    cus_add1: 'Dhaka',
    cus_add2: 'Dhaka',
    cus_city: 'Dhaka',
    cus_state: 'Dhaka',
    cus_postcode: '1000',
    cus_country: 'Bangladesh',
    cus_phone: customer.phone,
    cus_fax: '',
    ship_name: customer.name,
    ship_add1: 'Dhaka',
    ship_add2: 'Dhaka',
    ship_city: 'Dhaka',
    ship_state: 'Dhaka',
    ship_postcode: '1000',
    ship_country: 'Bangladesh',
  };

  const url = await requestGatewaySession(data, config.is_live === 'true');

  return { url, tranId: unique_tran_id };
};



export const filterPaymentsBySearchTerm = (results:any, searchTerm:any) => {
  // Make search case-insensitive
  const lowerCaseSearchTerm = searchTerm.toLowerCase();

  // Filter the results based on the search term
  return results.filter((payment:any) => {
      const username = payment.user?.username || ''; // Safely access nested property without toLowerCase
      const email = payment.user?.email || '';
      return username.toLowerCase().includes(lowerCaseSearchTerm) || email.toLowerCase().includes(lowerCaseSearchTerm);
  });
};
