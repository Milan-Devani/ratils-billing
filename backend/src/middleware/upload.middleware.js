'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { ValidationError } = require('../utils/errors');

const UPLOADS_ROOT = path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(UPLOADS_ROOT, { recursive: true });

const ALLOWED_MIMES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['application/pdf', '.pdf'],
  ['text/csv', '.csv'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx'],
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_ROOT);
  },
  filename: (_req, file, cb) => {
    const ext = ALLOWED_MIMES.get(file.mimetype) || path.extname(file.originalname).toLowerCase().slice(0, 8);
    const safeName = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
    cb(null, safeName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIMES.has(file.mimetype)) {
      return cb(new ValidationError('Unsupported file format. Allowed: JPG, PNG, WEBP, PDF, CSV, XLSX.'));
    }
    return cb(null, true);
  },
});

module.exports = { upload, UPLOADS_ROOT };
