import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';

import { pool, testDatabaseConnection } from './db.js';

import authRouter from './routes/auth.js';
import sessionRouter from './routes/session.js';
import mypinioRouter from './routes/mypinio.js';
import surveyProfileRouter from './routes/survey-profile.js';
import mypinioCallbacksRouter from './routes/mypinio-callbacks.js';
import adminRouter from './routes/admin.js';
import mypinioPostbackRouter from './routes/mypinio-postback.js';
import offerwallPostbackRouter from './routes/offerwall-postback.js';
import offerwallOffersRouter from './routes/offerwall-offers.js';
import offerwallAdminRouter from './routes/offerwall-admin.js';
import walletRouter from './routes/wallet.js';
import bootstrapRouter from './routes/bootstrap.js';
import adminUsersRouter from './routes/admin-users.js';
import adminWithdrawalsRouter from './routes/admin-withdrawals.js';

const app = express();

const PORT = Number(process.env.PORT) || 5000;
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

// =========================================================
// SECURITY MIDDLEWARE
// =========================================================

// Render (and Vercel) sit behind a reverse proxy — trust the first hop
// so Express sees the real client IP from X-Forwarded-For.
// Required for express-rate-limit to work correctly.
app.set('trust proxy', 1);

app.use(helmet());

app.use(cors({
  origin: CLIENT_URL,
  credentials: true
}));

// Preserve raw body for MyPinio postback signature verification.
app.use(
  '/api/integrations/mypinio/postback',
  express.raw({
    type: 'application/json',
    limit: '1mb'
  })
);

// Offerwall sends postbacks as POST form-urlencoded or GET query params.
app.use(
  '/api/integrations/offerwall/postback',
  express.urlencoded({ extended: false, limit: '64kb' })
);

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// =========================================================
// HEALTH CHECKS
// =========================================================

app.get('/api/health', (_req, res) => {
  res.status(200).json({
    success: true,
    message: 'Avenza API is running',
    environment: process.env.NODE_ENV || 'development',
    timestamp: new Date().toISOString()
  });
});

app.get('/api/health/database', async (_req, res) => {
  try {
    const result = await pool.query(
      'SELECT current_database() AS database, current_user AS username'
    );

    res.status(200).json({
      success: true,
      message: 'Database connection successful',
      database: result.rows[0].database,
      user: result.rows[0].username
    });
  } catch (error) {
    console.error('Database health check failed:', error);

    res.status(503).json({
      success: false,
      message: 'Database unavailable'
    });
  }
});

// =========================================================
// RATE LIMITING
// =========================================================

// Registration: each flow = 2 requests (options + verify).
// 20 requests = 10 real attempts per 30 min per IP.
const registerLimiter = rateLimit({
  windowMs: 30 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many registration attempts from this device. Please try again later.' }
});

// Login: each flow = 2 requests (options + verify).
// 30 requests = 15 real attempts per 15 min per IP.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many sign-in attempts. Please wait a few minutes.' }
});

// Recovery: sensitive but each flow = 2 requests.
// 10 requests = 5 real attempts per 30 min per IP.
const recoveryLimiter = rateLimit({
  windowMs: 30 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many recovery attempts. Please wait before trying again.' }
});

// General auth actions (add passkey, regen codes, device link): 30 per 15 min.
const authActionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests. Please wait a moment and try again.' }
});

// =========================================================
// AUTHENTICATION ROUTES
// =========================================================

app.use('/api/auth/register', registerLimiter, authRouter);
app.use('/api/auth/login', loginLimiter, authRouter);
app.use('/api/auth/recover', recoveryLimiter, authRouter);
app.use('/api/auth', authActionLimiter, authRouter);
app.use('/api/auth', sessionRouter);

// =========================================================
// MYPINIO ROUTES
// =========================================================

app.use('/api/mypinio', mypinioRouter);

app.use(
  '/api/integrations/mypinio',
  mypinioCallbacksRouter
);

app.use('/api/survey-profile', surveyProfileRouter);
app.use('/api/integrations/mypinio', mypinioPostbackRouter);

// =========================================================
// OFFERWALL ROUTES
// =========================================================

app.use('/api/integrations/offerwall', offerwallPostbackRouter);
app.use('/api/offerwall', offerwallOffersRouter);
app.use('/api/admin/offerwall', offerwallAdminRouter);

// =========================================================
// WALLET ROUTES
// =========================================================

app.use('/api/wallet', walletRouter);

// =========================================================
// BOOTSTRAP (one-time admin setup — disable after use)
// =========================================================

app.use('/api/bootstrap/admin', bootstrapRouter);

// =========================================================
// ADMINISTRATOR ROUTES
// =========================================================

app.use('/api/admin/users', adminUsersRouter);
app.use('/api/admin/withdrawals', adminWithdrawalsRouter);
app.use('/api/admin', adminRouter);

// =========================================================
// UNKNOWN ROUTES
// =========================================================

app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: 'Endpoint not found'
  });
});

// =========================================================
// START SERVER
// =========================================================

async function startServer() {
  try {
    await testDatabaseConnection();

    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Avenza API running at http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('Failed to start Avenza API:', error);
    await pool.end();
    process.exit(1);
  }
}

startServer();
