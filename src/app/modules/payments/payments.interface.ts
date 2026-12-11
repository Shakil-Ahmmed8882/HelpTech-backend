import { Document, Types } from 'mongoose';

export interface IPayment extends Document<Types.ObjectId> {
  user: string;
  amount: number;
  transactionID : string;
  checkoutTransactionID?: string;
  status?: 'PENDING' | 'PAID' | 'FAILED';
}
