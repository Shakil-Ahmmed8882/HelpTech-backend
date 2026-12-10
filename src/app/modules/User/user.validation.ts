import { z } from 'zod';

export const createUserValidationSchema = z.object({
  body: z.object({
    username: z.string(),
    email: z.string().email(),
    password: z.string().optional(),
    role: z.enum(['admin', 'user']).optional(), 
    img: z.string().optional(), 
  }),
});

export const updateUserValidationSchema = z.object({
  body: z.object({
    username: z.string().optional(), 
    email: z.string().email().optional(),
    bio: z.string().optional(),
    password: z.string().optional(),
    isVerified: z.boolean().optional(),
    profilePhoto: z.string().optional(),
    role: z.enum(['admin', 'user']).optional(),
    status: z.enum(['ACTIVE', 'BLOCKED']).optional(),
    img: z.string().optional(), 
    notificationPreferences: z.object({
      newFollower: z.boolean(),
      commentOnPost: z.boolean(),
      votesOnPost: z.boolean(),
      newPremiumPost: z.boolean(),
      paymentReceipts: z.boolean(),
      securityAlerts: z.boolean(),
    }).optional(),
    privacy: z.object({
      showEmail: z.boolean(),
      showFollowers: z.boolean(),
      profilePublic: z.boolean(),
    }).optional(),
  }),
});

export const UserValidations = {
  createUserValidationSchema,
  updateUserValidationSchema,
};
