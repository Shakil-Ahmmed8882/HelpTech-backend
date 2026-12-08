import { z } from 'zod';

// Credential login: email + password are both required.
const loginValidationSchema = z.object({
  body: z.object({
    email: z
      .string({ required_error: 'User Email is required.' })
      .trim()
      .email('Please enter a valid email.'),
    password: z
      .string({ required_error: 'Password is required.' })
      .min(1, 'Password is required.'),
  }),
});

// Social login (Google/GitHub via NextAuth), called server-to-server with the internal key.
// Providers can return null for name/photo, so accept null and normalise it in the service.
const socialLoginValidationSchema = z.object({
  body: z.object({
    username: z.string().nullish(),
    profilePhoto: z.string().nullish(),
    email: z
      .string({ required_error: 'User Email is required.' })
      .trim()
      .email('Please enter a valid email.'),
  }),
});

// The refresh token comes from the Cookie header or, for server-side callers, the JSON body.
const refreshTokenValidationSchema = z.object({
  body: z
    .object({ refreshToken: z.string().optional() })
    .passthrough()
    .optional()
    .default({}),
  cookies: z
    .object({ refreshToken: z.string().optional() })
    .passthrough()
    .optional()
    .default({}),
});

export const registerUserValidationSchema = z.object({
  body: z.object({
    username: z.string(),
    email: z.string().email(),
    password: z
      .string({ required_error: 'Password is required.' })
      .min(6, 'Must be at least 6 characters.'),
    profilePhoto: z.string().optional(),
  }),
});



const forgetPasswordValidationSchema = z.object({
  body: z.object({
    userId: z.string({
      required_error: 'User id is required!',
    }),
  }),
});

const resetPasswordValidationSchema = z.object({
  body: z.object({
    userId: z.string({
      required_error: 'User id is required!',
    }),
    newPassword: z.string({
      required_error: 'User password is required!',
    }),
  }),
});



export const AuthValidation = {
  loginValidationSchema,
  socialLoginValidationSchema,
  refreshTokenValidationSchema,
  registerUserValidationSchema,
  resetPasswordValidationSchema,
  forgetPasswordValidationSchema

};
