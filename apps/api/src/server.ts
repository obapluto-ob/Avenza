import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';

import { pool, testDatabaseConnection } from './db.js';
import authRouter from './routes/auth.js';
import sessionRouter from './routes/session.js';
import mypinioRouter from './routes/mypinio.js';
import surveyProfileRouter from './routes/survey-profile.js';
const app = express();

const PORT = Number(process.env.PORT) || 5000;
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

app.use(helmet());

app.use(cors({
  origin: CLIENT_URL,
  credentials: true
}));

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Health check
app.get('/api/health', (_req, res) => {
  res.status(200).json({
    success: true,
    message: 'Avenza API is running',
    environment: process.env.NODE_ENV || 'development',
    timestamp: new Date().toISOString()
  });
});

// Database health check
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

// Authentication routes
app.use('/api/auth', authRouter);

// MyPinio survey routes
app.use('/api/mypinio', mypinioRouter);
app.use('/api/survey-profile', surveyProfileRouter);

// Session management routes
app.use('/api/auth', sessionRouter);

// Unknown routes
app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: 'Endpoint not found'
  });
});

// Start server after database connection succeeds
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
