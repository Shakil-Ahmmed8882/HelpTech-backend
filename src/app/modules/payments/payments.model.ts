import mongoose, { Schema, Model } from 'mongoose';
import { IPayment } from './payments.interface';

const postSchema = new Schema<IPayment>(
  {
    user: {
      type: String,
      ref: 'User',
      required: true,
      index: true,
    },
    amount: Number,
    transactionID: String,
    checkoutTransactionID: { type: String, index: true },
    status: { type: String, enum: ['PENDING', 'PAID', 'FAILED'], default: 'PENDING' },
  },
  { timestamps: true },
);

export const Payment = (mongoose.models.Payment as Model<IPayment> | undefined) || mongoose.model<IPayment>('Payment', postSchema);
