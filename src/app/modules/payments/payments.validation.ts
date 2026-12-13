import { z } from 'zod';

const createPaymentSchema = z.object({
  body: z.object({
    provider: z.enum(['SSLCOMMERZ', 'BKASH']),
    customerPhone: z.string().optional(),
  }).superRefine((body, context) => {
    if (body.provider === 'SSLCOMMERZ' && !/^(?:\+?8801|01)[3-9]\d{8}$/.test(body.customerPhone ?? '')) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['customerPhone'], message: 'Enter a valid Bangladesh mobile number for SSLCommerz checkout.' });
    }
  }),
});

export const pamentValidations = {
  createPaymentSchema,
};
