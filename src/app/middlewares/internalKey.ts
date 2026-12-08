import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import httpStatus from 'http-status';
import config from '../config';
import AppError from '../errors/AppError';

// Guards endpoints that only the Next.js server may call (e.g. /auth/social-login).
// Fails closed: if INTERNAL_AUTH_KEY is not configured nobody gets in.
const internalKey = (req: Request, _res: Response, next: NextFunction) => {
  const expected = config.internal_auth_key;

  if (!expected) {
    return next(
      new AppError(httpStatus.INTERNAL_SERVER_ERROR, 'INTERNAL_AUTH_KEY is not configured.'),
    );
  }

  const given = String(req.headers['x-internal-key'] || '');
  const a = Buffer.from(given);
  const b = Buffer.from(expected);

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return next(new AppError(httpStatus.UNAUTHORIZED, 'You are not authorized!'));
  }

  next();
};

export default internalKey;
