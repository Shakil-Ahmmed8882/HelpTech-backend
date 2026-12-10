/// <reference path="../src/app/interface/index.d.ts" />
/// <reference path="../src/app/modules/payments/sslcommerz-lts.d.ts" />
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import app from '../src/app';
import config from '../src/app/config';

// Vercel runs this file as a serverless function: no app.listen(), and the MongoDB connection
// is created once per warm instance and reused by every request after that.
let connection: Promise<typeof mongoose> | null = null;

const connectDatabase = () => {
  if (!connection) {
    connection = mongoose
      .connect(config.database_url as string, { serverSelectionTimeoutMS: 8000 })
      .catch((error) => {
        connection = null; // let the next request try again
        throw error;
      });
  }
  return connection;
};

export default async function handler(req: Request, res: Response) {
  try {
    await connectDatabase();
  } catch (error: any) {
    console.error('[db] connection failed:', error?.message);
    res.status(500).json({ success: false, message: 'Database connection failed' });
    return;
  }

  return app(req, res);
}
