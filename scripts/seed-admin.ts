import dns from 'dns';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import config from '../src/app/config';
import { User } from '../src/app/modules/User/user.model';

dns.setServers((process.env.DNS_SERVERS || '8.8.8.8,1.1.1.1').split(',').map((s) => s.trim()));

const email = process.env.ADMIN_EMAIL?.trim();
const password = process.env.ADMIN_PASSWORD;

if (!email || !password || password.length < 12) {
  throw new Error('Set ADMIN_EMAIL and an ADMIN_PASSWORD with at least 12 characters before seeding an admin.');
}

(async () => {
  await mongoose.connect(config.database_url as string);
  const hash = await bcrypt.hash(password, Number(config.bcrypt_salt_rounds) || 10);
  const user = await User.findOneAndUpdate(
    { email },
    { $set: { username: 'Admin', email, password: hash, role: 'admin', status: 'ACTIVE', isVerified: true } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  console.log('admin seeded:', user.email, user.role);
  await mongoose.disconnect();
})().catch(async () => {
  console.error('Admin seeding failed. Check the configured database and try again.');
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
