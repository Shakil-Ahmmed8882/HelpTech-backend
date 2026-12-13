import { Document, Types } from 'mongoose';

export interface IPayment extends Document<Types.ObjectId> {
  user: string;
  amount: number;
  provider?: 'SSLCOMMERZ' | 'BKASH';
  transactionID : string;
  checkoutTransactionID?: string;
  providerPaymentId?: string;
  status?: 'PENDING' | 'PAID' | 'FAILED';
}
