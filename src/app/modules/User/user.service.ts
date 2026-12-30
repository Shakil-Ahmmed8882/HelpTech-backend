import QueryBuilder from '../../builder/QueryBuilder';
import config from '../../config';
import { createToken } from '../Auth/auth.utils';
import { PUBLIC_USER_FIELDS, UserSearchableFields } from './user.constant';
import { IUser } from './user.interface';
import { User } from './user.model';
import bcryptJs from 'bcryptjs';
import httpStatus from 'http-status';
import AppError from '../../errors/AppError';
const createUser = async (user: IUser) => {
  user.password = await bcryptJs.hash(
    user.password,
    Number(config.bcrypt_salt_rounds),
  );
  return await User.create(user);
};

const findUserById = async (userId: string, viewer: { userId: string; role: string }) => {
  const user = await User.findById(userId).select('-password');
  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, 'This user is not found!');
  }

  const isOwner = viewer.userId === String(user._id);
  const isAdmin = viewer.role === 'admin';
  const privacy = user.privacy;
  if (!isOwner && !isAdmin && !privacy?.profilePublic) {
    // Conceal the existence of profiles that are private to other members.
    throw new AppError(httpStatus.NOT_FOUND, 'This user is not found!');
  }

  const result = user.toObject() as Record<string, unknown>;
  delete result.password;
  if (!isOwner && !isAdmin) {
    if (!privacy?.showEmail) delete result.email;
    if (!privacy?.showFollowers) {
      delete result.followers;
      delete result.followings;
    }
    delete result.privacy;
  }

  return result;
};

const getAllUsers = async (query: Record<string, unknown>, viewer: { role: string }) => {
  const isAdmin = viewer.role === 'admin';
  const userQuery = new QueryBuilder(
    User.find(),
    isAdmin ? query : { ...query, fields: PUBLIC_USER_FIELDS.split(' ').join(',') },
  )
    .search(UserSearchableFields)
    .filter()
    .sort()
    .paginate()
    .fields();

  const result = await userQuery.modelQuery;
  const metaData = await userQuery.countTotal();
  return {
    meta: metaData,
    data: result,
  };
};

// Only an administrator may change these.
const ADMIN_ONLY_FIELDS = ['role', 'status', 'isVerified'] as const;

const updateUserById = async (
  userId: string,
  payload: Partial<IUser>,
  viewer: { role: string },
) => {
  const changes = { ...payload };
  if (viewer.role !== 'admin') {
    ADMIN_ONLY_FIELDS.forEach((field) => delete changes[field]);
  }

  const user = await User.findByIdAndUpdate({ _id: userId }, changes, {
    new: true,
    runValidators: true,
  });



  const jwtPayload = {
    userId: user._id,
    username: user.username,
    email: user.email,
    role: user.role,
    profilePhoto: user.profilePhoto
  };

  const accessToken = createToken(
    jwtPayload,
    config.jwt_access_secret as string,
    config.jwt_access_expires_in as string,
  );

  return {
    accessToken,
  };
};

const deleteUserById = async (userId: string) => {
  const result = await User.findByIdAndDelete(userId);
  return result;
};

export const UserService = {
  createUser,
  findUserById,
  getAllUsers,
  updateUserById,
  deleteUserById,
};
