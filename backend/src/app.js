'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const hpp = require('hpp');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

const { getEnv } = require('./config/env');
const { checkHealth } = require('./db/postgres');
const { UPLOADS_ROOT } = require('./middleware/upload.middleware');
const { notFoundMiddleware, errorMiddleware } = require('./middleware/error.middleware');
const settingsService = require('./services/settings.service');

const authRoutes = require('./routes/auth.routes');
const catalogRoutes = require('./routes/catalog.routes');
const posSalesRoutes = require('./routes/pos-sales.routes');
const operationsRoutes = require('./routes/operations.routes');
const reportsExpensesRoutes = require('./routes/reports-expenses.routes');
const adminSettingsRoutes = require('./routes/admin-settings.routes');

function createApp() {
  const env = getEnv();
  const app = express();

  if (env.isProd) {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin(origin, cb) {
        if (!origin || !env.isProd) return cb(null, true);
        if (env.corsOrigins.includes(origin)) return cb(null, true);
        return cb(new Error('Origin not permitted by CORS'));
      },
      credentials: true,
    })
  );

  app.use(compression());
  app.use(cookieParser());
  app.use(
    express.json({
      limit: '10mb',
      verify: (req, _res, buf) => {
        if (req.originalUrl && req.originalUrl.includes('/webhooks/whatsapp')) {
          req.rawBody = Buffer.from(buf);
        }
      },
    })
  );
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  app.use(hpp());

  if (env.nodeEnv === 'development') {
    app.use(morgan('dev'));
  }

  if (!env.isTest) {
    app.use(
      '/api',
      rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 1500,
        standardHeaders: true,
        legacyHeaders: false,
      })
    );
  }

  app.use('/uploads', express.static(UPLOADS_ROOT));

  // Public health & landing branding summary
  app.get('/api/v1/health', async (_req, res) => {
    try {
      const dbHealth = await checkHealth();
      return res.status(200).json({ success: true, status: 'ready', database: dbHealth });
    } catch {
      return res.status(503).json({ success: false, status: 'not_ready' });
    }
  });

  app.get('/api/v1/public/shop-info', async (_req, res) => {
    try {
      const s = await settingsService.getShopSettings();
      return res.json({
        success: true,
        data: {
          shop_name: s?.shop_name || 'Retail Store',
          tagline: s?.tagline || '',
          business_type: s?.business_type || 'general',
          logo_url: s?.logo_url || '',
          currency_symbol: s?.currency_symbol || '₹',
          city: s?.city || '',
          state: s?.state || '',
        },
      });
    } catch {
      return res.json({ success: true, data: { shop_name: 'Retail Store', currency_symbol: '₹' } });
    }
  });

  // Mount public webhook routes BEFORE authenticated /api/v1 routers
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1', adminSettingsRoutes);
  app.use('/api/v1', catalogRoutes);
  app.use('/api/v1', posSalesRoutes);
  app.use('/api/v1', operationsRoutes);
  app.use('/api/v1', reportsExpensesRoutes);

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}

module.exports = { createApp };
