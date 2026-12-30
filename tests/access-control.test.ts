import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import bcryptJs from 'bcryptjs';
import express from 'express';
import jwt from 'jsonwebtoken';
import config from '../src/app/config';
import QueryBuilder from '../src/app/builder/QueryBuilder';
import globalErrorHandler from '../src/app/middlewares/globalErrorhandler';
import { AuthServices } from '../src/app/modules/Auth/auth.service';
import { AnalyticRoutes } from '../src/app/modules/analytics/analytics.route';
import { Post } from '../src/app/modules/post/post.model';
import { PostService } from '../src/app/modules/post/post.service';
import { User } from '../src/app/modules/User/user.model';
import { UserRoutes } from '../src/app/modules/User/user.route';

const originalConfig = { ...config };
const authorId = '507f1f77bcf86cd799439011';
const readerId = '507f1f77bcf86cd799439012';
const spies: ReturnType<typeof spyOn>[] = [];
const track = (spy: ReturnType<typeof spyOn>) => { spies.push(spy); return spy; };

beforeEach(() => Object.assign(config, {
  jwt_access_secret: 'test-access',
  jwt_refresh_secret: 'test-refresh',
  jwt_access_expires_in: '1h',
  jwt_refresh_expires_in: '1d',
  bcrypt_salt_rounds: '4',
}));
afterEach(() => {
  for (const spy of spies.reverse()) spy.mockRestore();
  spies.length = 0;
  Object.assign(config, originalConfig);
});

const account = (values: Record<string, unknown> = {}) =>
  new User({ _id: readerId, username: 'Reader', email: 'reader@example.com', password: 'hash', ...values });

describe('private account fields', () => {
  test('a password hash is left out of every response', () => {
    expect(account().toJSON()).not.toHaveProperty('password');
    expect(JSON.stringify({ data: [account()] })).not.toContain('hash');
  });

  test('queries do not load the hash unless sign-in asks for it', () => {
    const projection = (query: any) => { query._applyPaths(); return query._fields; };
    expect(projection(User.findOne({}))).toEqual({ password: 0 });
    expect(projection(User.findOne({}).select('+password'))?.password).not.toBe(0);
  });

  test('sign-in still checks the password', async () => {
    const user = account({ password: await bcryptJs.hash('right-password', 4) });
    const select = track(spyOn(User, 'findOne').mockReturnValue({
      select: async (fields: string) => (fields === '+password' ? user : account({ password: undefined })),
    } as any));
    const tokens = await AuthServices.loginUser({ email: user.email, password: 'right-password' });
    expect(tokens.accessToken).toBeTruthy();
    await expect(AuthServices.loginUser({ email: user.email, password: 'wrong' })).rejects.toMatchObject({ statusCode: 401 });
    expect(select).toHaveBeenCalledTimes(2);
  });
});

describe('request filters', () => {
  const filterFor = (query: Record<string, unknown>) =>
    new QueryBuilder(Post.find({ isDeleted: false, isPremium: false }) as any, query).filter().modelQuery.getFilter();

  test('a visitor cannot replace the premium or deleted rule', () => {
    expect(filterFor({ isPremium: 'true', isDeleted: 'true' })).toEqual({
      isDeleted: false,
      isPremium: false,
      $and: [{ isPremium: 'true', isDeleted: 'true' }],
    });
  });

  test('operators and password lookups are dropped', () => {
    expect(filterFor({ $where: '1', password: 'x', category: 'web' })).toEqual({
      isDeleted: false,
      isPremium: false,
      $and: [{ category: 'web' }],
    });
  });
});

describe('opening one premium post', () => {
  const premiumPost = () => {
    const post = new Post({ title: 'Paid guide', content: 'Full text', category: 'web', isPremium: true, author: authorId });
    track(spyOn(Post, 'findById').mockReturnValue({ populate: async () => post } as any));
  };

  test('a free reader gets the title but not the text', async () => {
    premiumPost();
    const post: any = await PostService.findPostById('id', { userId: readerId, role: 'user', isPremiumUser: false });
    expect(post).toMatchObject({ title: 'Paid guide', content: '', isLocked: true });
  });

  test.each([
    ['a premium member', { userId: readerId, role: 'user', isPremiumUser: true }],
    ['the author', { userId: authorId, role: 'user', isPremiumUser: false }],
    ['an administrator', { userId: readerId, role: 'admin', isPremiumUser: false }],
  ])('%s gets the full text', async (_who, viewer) => {
    premiumPost();
    const post: any = await PostService.findPostById('id', viewer);
    expect(post.content).toBe('Full text');
  });
});

describe('who can become an administrator', () => {
  const call = async (method: string, path: string, body?: unknown, role?: string) => {
    const app = express();
    app.use(express.json());
    app.use('/users', UserRoutes);
    app.use('/analytics', AnalyticRoutes);
    app.use(globalErrorHandler as any);
    const server = app.listen(0);
    try {
      const { port } = server.address() as { port: number };
      const token = role && jwt.sign({ userId: readerId, email: 'reader@example.com', role }, 'test-access');
      return await fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        headers: { 'content-type': 'application/json', ...(token ? { authorization: token } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } finally {
      server.close();
    }
  };
  const newAdmin = { username: 'Mallory', email: 'mallory@example.com', password: 'secret', role: 'admin' };

  test('a visitor or member cannot create an account with a role', async () => {
    track(spyOn(User, 'findOne').mockResolvedValue(account() as any));
    const create = track(spyOn(User, 'create'));
    expect((await call('POST', '/users', newAdmin)).status).toBe(401);
    expect((await call('POST', '/users', newAdmin, 'user')).status).toBe(401);
    expect(create).not.toHaveBeenCalled();
  });

  test('a member can edit their profile but not their role', async () => {
    track(spyOn(User, 'findOne').mockResolvedValue(account() as any));
    const update = track(spyOn(User, 'findByIdAndUpdate').mockResolvedValue(account() as any));
    const res = await call('PATCH', `/users/${readerId}`, { bio: 'Hello', role: 'admin', status: 'ACTIVE', isVerified: true }, 'user');
    expect(res.status).toBe(200);
    expect(update.mock.calls[0][1]).toEqual({ bio: 'Hello' });
  });

  test('an administrator can still change a role', async () => {
    track(spyOn(User, 'findOne').mockResolvedValue(account({ role: 'admin' }) as any));
    const update = track(spyOn(User, 'findByIdAndUpdate').mockResolvedValue(account() as any));
    await call('PATCH', `/users/${authorId}`, { role: 'admin' }, 'admin');
    expect(update.mock.calls[0][1]).toEqual({ role: 'admin' });
  });

  test('the activity list needs an administrator', async () => {
    expect((await call('GET', '/analytics')).status).toBe(401);
  });
});
