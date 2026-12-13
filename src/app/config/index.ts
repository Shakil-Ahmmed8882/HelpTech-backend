import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.join((process.cwd(), '.env')) });

export default {
  NODE_ENV: process.env.NODE_ENV,
  port: process.env.PORT,
  database_url: process.env.DATABASE_URL,
  jwt_access_secret: process.env.JWT_ACCESS_SECRET,
  jwt_access_expires_in: process.env.JWT_ACCESS_EXPIRES_IN,
  jwt_refresh_secret: process.env.JWT_REFRESH_SECRET,
  jwt_refresh_expires_in: process.env.JWT_REFRESH_EXPIRES_IN,
  bcrypt_salt_rounds: process.env.BCRYPT_SALT_ROUND,
  reset_pass_ui_link: process.env.reset_pass_ui_link,
  store_id: process.env.STORE_ID?.trim(),
  store_passwd: process.env.STORE_PASSWD?.trim(),
  is_live: process.env.IS_LIVE?.trim().toLowerCase(),
  bkash_base_url: process.env.BKASH_BASE_URL?.trim(),
  bkash_username: process.env.BKASH_USERNAME?.trim(),
  bkash_password: process.env.BKASH_PASSWORD?.trim(),
  bkash_app_key: process.env.BKASH_APP_KEY?.trim(),
  bkash_app_secret: process.env.BKASH_APP_SECRET?.trim(),
  bkash_callback_url: process.env.BKASH_CALLBACK_URL?.trim(),
  premium_price_bdt: Number(process.env.PREMIUM_PRICE_BDT ?? process.env.PREMIUM_PRICE ?? 500),
  server_url: process.env.SERVER_URL?.trim(),
  client_url: process.env.CLIENT_URL?.trim(),
  free_content_access_secret: process.env.FREE_CONTENT_ACCESS_SECRET,
  internal_auth_key: process.env.INTERNAL_AUTH_KEY,
  
};
