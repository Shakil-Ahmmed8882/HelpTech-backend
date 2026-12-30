import httpStatus from 'http-status';
import config from '../../config';
import AppError from '../../errors/AppError';

import bcryptJs from 'bcryptjs';

import { TLoginUser } from './auth.interface';
import { createToken, verifyToken } from './auth.utils';
import { demoProfileUrl } from '../../contants';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { sendEmail } from '../../utils/sendEmail';
import { USER_ROLE } from '../User/user.utils';
import { User } from '../User/user.model';
import { LoginActivityService } from '../loginActivity/loginActivity.service';
import { Request } from 'express';


const buildTokens = (user: any) => {
  const jwtPayload = {
    userId: user._id,
    username: user.username,
    email: user.email,
    role: user.role,
    profilePhoto: user.profilePhoto,
    isPremiumUser: user.isPremiumUser,
  };

  const accessToken = createToken(
    jwtPayload,
    config.jwt_access_secret as string,
    config.jwt_access_expires_in as string,
  );

  const refreshToken = createToken(
    jwtPayload,
    config.jwt_refresh_secret as string,
    config.jwt_refresh_expires_in as string,
  );

  return { accessToken, refreshToken };
};

const assertNotBlocked = (user: any) => {
  if (user.status === 'BLOCKED') {
    throw new AppError(httpStatus.FORBIDDEN, 'This user is blocked !');
  }
};

// Credential login. Email AND password are required; accounts that were created through
// Google/GitHub have no password and must keep using those providers.
const loginUser = async (payload: { email: string; password: string }) => {
  const user = await User.findOne({ email: payload.email }).select('+password');

  // Same message for "no such user", "social-only account" and "wrong password" so the
  // endpoint can't be used to find out which emails are registered.
  const invalid = new AppError(httpStatus.UNAUTHORIZED, 'Invalid email or password.');

  if (!user || !user.password) throw invalid;

  const isPasswordMatched = await bcryptJs.compare(payload.password, user.password);
  if (!isPasswordMatched) throw invalid;

  assertNotBlocked(user);

  return buildTokens(user);
};

// Google / GitHub login. Only reachable server-to-server (internal key middleware): the
// NextAuth callback has already verified the person with the provider.
const socialLogin = async (payload: {
  email: string;
  username?: string | null;
  profilePhoto?: string | null;
}) => {
  let user = await User.findOne({ email: payload.email });

  if (!user) {
    user = await User.create({
      username: payload.username?.trim() || payload.email.split('@')[0],
      email: payload.email,
      profilePhoto: payload.profilePhoto || demoProfileUrl,
      role: USER_ROLE.user,
    });
  }

  assertNotBlocked(user);

  return buildTokens(user);
};

const refreshToken = async (token?: string) => {
  if (!token) {
    throw new AppError(httpStatus.UNAUTHORIZED, 'Refresh token is required!');
  }

  let decoded;
  try {
    decoded = verifyToken(token, config.jwt_refresh_secret as string);
  } catch {
    throw new AppError(httpStatus.UNAUTHORIZED, 'Invalid or expired refresh token.');
  }

  const user = await User.findOne({ email: decoded.email });

  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, 'This user is not found !');
  }

  assertNotBlocked(user);

  const { accessToken } = buildTokens(user);

  return { accessToken };
};

const registerUser = async (userData: TLoginUser) => {
  const existedUser = await User.findOne({ email: userData.email });

  if (existedUser) {
    throw new AppError(
      httpStatus.CONFLICT,
      'User already exist using this same email.',
    );
  }

  // A single insert is already atomic. (The old code opened a transaction, returned without
  // ever committing it and ended the session in `finally`, so every registration was rolled
  // back: tokens were issued for a user that was never saved.)
  const createdUser = await User.create({
    ...userData,
    password: await bcryptJs.hash(
      userData.password as string,
      Number(config.bcrypt_salt_rounds),
    ),
    profilePhoto: userData.profilePhoto || demoProfileUrl,
    role: USER_ROLE.user,
  });

  return buildTokens(createdUser);
};

const forgetPassword = async (userId: string) => {
  // checking if the user is exist
  const user = await User.findById(userId);

  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, 'This user is not found !');
  }

 

  // checking if the user is blocked
  const userStatus = user?.status;

  if (userStatus === 'BLOCKED') {
    throw new AppError(httpStatus.FORBIDDEN, 'This user is blocked ! !');
  }

  
  const jwtPayload = {
    userId: user._id,
    username: user.username,
    email: user.email,
    role: user.role,
    profilePhoto: user.profilePhoto,
    isPremiumUser:user.isPremiumUser,
  };

  const resetToken = createToken(jwtPayload,config.jwt_access_secret as string,'10m');

  const resetUILink = `${config.reset_pass_ui_link}?id=${user._id}&token=${resetToken} `;

  sendEmail(user.email, resetUILink);

  console.log(resetUILink);
};




const resetPassword = async (
  payload: { userId: string; newPassword: string },
  token: string,
) => {
  // checking if the user is exist
  const user = await User?.findById(payload?.userId);


  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, 'This user is not found !');
  }
  // checking if the user is already deleted
  
  // checking if the user is blocked
  const userStatus = user?.status;

  if (userStatus === 'BLOCKED') {
    throw new AppError(httpStatus.FORBIDDEN, 'This user is blocked ! !');
  }

  const decoded = jwt.verify(
    token,
    config.jwt_access_secret as string,
  ) as JwtPayload;


  if (payload.userId !== decoded.userId) {
    console.log(payload.userId, decoded.userId);
    throw new AppError(httpStatus.FORBIDDEN, 'You are forbidden!');
  }

  //hash new password
  const newHashedPassword = await bcryptJs.hash(
    payload.newPassword,
    Number(config.bcrypt_salt_rounds),
  );

  await User.findOneAndUpdate(
    {
      _id: decoded.userId,
      role: decoded.role,
    },
    {
      password: newHashedPassword,
      passwordChangedAt: new Date(),
    },
  );
};




export const AuthServices = {
  loginUser,
  socialLogin,
  refreshToken,
  registerUser,
  resetPassword,
  forgetPassword
};
