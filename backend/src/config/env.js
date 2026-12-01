'use strict';

const path = require('path');
const crypto = require('crypto');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

const DEV_JWT_FALLBACK = crypto.randomBytes(48).toString('hex');
const DEV_ENC_FALLBACK = crypto.randomBytes(32).toString('hex');

function getEnv() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';
  const isTest = nodeEnv === 'test';

  const databaseUrl = (process.env.DATABASE_URL || '').trim();
  const jwtSecret = (process.env.JWT_SECRET || '').trim() || (isProd ? '' : DEV_JWT_FALLBACK);
  const encKeyHex =
    (process.env.SETTINGS_ENCRYPTION_KEY || '').trim() || (isProd ? '' : DEV_ENC_FALLBACK);

  if (isProd) {
    if (!databaseUrl) {
      throw new Error('FATAL: DATABASE_URL (Supabase PostgreSQL) is required in production.');
    }
    if (!jwtSecret || jwtSecret.length < 32) {
      throw new Error('FATAL: JWT_SECRET must be at least 32 characters in production.');
    }
    if (!/^[0-9a-fA-F]{64}$/.test(encKeyHex)) {
      throw new Error('FATAL: SETTINGS_ENCRYPTION_KEY must be 64 hex characters (32 bytes) in production.');
    }
  }

  return {
    nodeEnv,
    isProd,
    isTest,
    port: parseInt(process.env.PORT, 10) || 5000,
    host: process.env.HOST || '0.0.0.0',
    corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    databaseUrl,
    databaseSsl: process.env.DATABASE_SSL !== 'false',
    databaseSslRejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED === 'true',
    databasePoolMax: parseInt(process.env.DATABASE_POOL_MAX, 10) || 10,
    pgliteDataDir:
      process.env.PGLITE_DATA_DIR ||
      (isTest ? 'memory://' : path.join(__dirname, '..', '..', '.local-pgdata')),
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '24h',
    cookieSecure: isProd || process.env.COOKIE_SECURE === 'true',
    encKeyHex: /^[0-9a-fA-F]{64}$/.test(encKeyHex)
      ? encKeyHex
      : crypto.createHash('sha256').update(encKeyHex).digest('hex'),
    whatsappEnv: {
      accessToken: (process.env.WHATSAPP_ACCESS_TOKEN || '').trim(),
      phoneNumberId: (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim(),
      wabaId: (process.env.WHATSAPP_WABA_ID || '').trim(),
      apiVersion: (process.env.WHATSAPP_API_VERSION || 'v21.0').trim(),
      webhookVerifyToken: (process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '').trim(),
      appSecret: (process.env.WHATSAPP_APP_SECRET || '').trim(),
    },
  };
}

function encryptJsonSecret(obj) {
  const { encKeyHex } = getEnv();
  const key = Buffer.from(encKeyHex, 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(obj || {});
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptJsonSecret(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return {};
  try {
    const [ivB64, tagB64, dataB64] = token.split('.');
    const { encKeyHex } = getEnv();
    const key = Buffer.from(encKeyHex, 'hex');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivB64, 'base64url')
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64url')),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString('utf8'));
  } catch {
    return {};
  }
}

module.exports = { getEnv, encryptJsonSecret, decryptJsonSecret };
