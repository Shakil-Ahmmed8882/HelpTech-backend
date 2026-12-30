import mongoose, { Schema } from 'mongoose';
import { IPrivacySettings, IUser } from './user.interface';
import { validateEmail } from './user.utils';

// User Schema
const userSchema: Schema<IUser> = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      unique: true,
      required: true,
      validate: [validateEmail, 'Please fill a valid email address'],
      match: [
        /^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/,
        'Please fill a valid email address',
      ]      
    },
    password: {
      type: String,
      required: false,
      select: false,
    },
    role: {
      type: String,
      enum: ['admin', 'user'],
      default: 'user',
    },
    bio: {
      type: String,
      default: '',
    },
    profilePhoto: {
      type: String,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'BLOCKED'],
      default: 'ACTIVE',
    },
    isPremiumUser: {
      type: Boolean,
      default: false,
    },
    followers: {
      type: Number,
      default: 0,
    },
    followings: {
      type: Number,
      default: 0,
    },
    posts: {
      type: Number,
      default: 0,
    },
    notificationPreferences: {
      newFollower: { type: Boolean, default: true },
      commentOnPost: { type: Boolean, default: true },
      votesOnPost: { type: Boolean, default: true },
      newPremiumPost: { type: Boolean, default: true },
      paymentReceipts: { type: Boolean, default: true },
      securityAlerts: { type: Boolean, default: true },
    },
    privacy: {
      type: new Schema<IPrivacySettings>(
        {
          showEmail: { type: Boolean, default: false },
          showFollowers: { type: Boolean, default: false },
          profilePublic: { type: Boolean, default: false },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
  },
  {
    timestamps: true,
    // Second guard: even a query that asks for the hash can't put it in a response.
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.password;
        return ret;
      },
    },
  },
);

export const User =
  mongoose.models.User || mongoose.model<IUser>('User', userSchema);
