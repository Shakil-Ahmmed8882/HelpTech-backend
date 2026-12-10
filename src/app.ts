/* eslint-disable no-undef */
/* eslint-disable no-unused-vars */
/* eslint-disable @typescript-eslint/no-unused-vars */
/* eslint-disable @typescript-eslint/no-explicit-any */
import cors from 'cors';
import express, { Application } from 'express';
import globalErrorHandler from './app/middlewares/globalErrorhandler';
import notFound from './app/middlewares/notFound';
import router from './app/routes';
import cookieParser from 'cookie-parser';
import config from './app/config';
const app: Application = express();

//parsers
app.use(express.json());

// Allowed browser origins. Add the production site through CLIENT_URL (no code change needed).
const allowedOrigins = Array.from(
  new Set(
    ['http://localhost:3000', 'https://help-tech-client.vercel.app', config.client_url]
      .filter((origin): origin is string => Boolean(origin))
      .map((origin) => origin.replace(/\/+$/, '')),
  ),
);
app.use(cors({ origin: allowedOrigins }));
app.use(cookieParser())
// application routes
app.use('/api/v1', router);

app.get('/', (req, res) => {
  res.status(200).json({
    message: 'Welcome to the HelpTech API Service',
  });
});

app.use(globalErrorHandler);

//Not Found
app.use(notFound);

export default app;
