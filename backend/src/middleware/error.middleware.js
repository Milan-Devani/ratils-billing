'use strict';

const { ZodError } = require('zod');
const { AppError } = require('../utils/errors');

function mapPostgresError(err) {
  if (!err || !err.code) return null;

  // Unique violation
  if (err.code === '23505') {
    const constraint = String(err.constraint || '').toLowerCase();
    if (constraint.includes('sku')) {
      return new AppError('A product variant with this SKU already exists.', 409, 'DUPLICATE_SKU');
    }
    if (constraint.includes('barcode')) {
      return new AppError('This barcode is already assigned to another product variant.', 409, 'DUPLICATE_BARCODE');
    }
    if (constraint.includes('supplier_inv')) {
      return new AppError('A purchase bill with this supplier invoice number already exists for this supplier.', 409, 'DUPLICATE_SUPPLIER_INVOICE');
    }
    if (constraint.includes('username')) {
      return new AppError('This username is already taken.', 409, 'DUPLICATE_USERNAME');
    }
    if (constraint.includes('email')) {
      return new AppError('This email address is already registered.', 409, 'DUPLICATE_EMAIL');
    }
    if (constraint.includes('categories_name') || constraint.includes('categories_slug')) {
      return new AppError('A category with this name already exists.', 409, 'DUPLICATE_CATEGORY');
    }
    return new AppError('A record with these unique details already exists.', 409, 'DUPLICATE_RECORD');
  }

  // Foreign key restrict violation
  if (err.code === '23503') {
    return new AppError(
      'This record is referenced by existing transactions and cannot be deleted. Archive or deactivate it instead.',
      409,
      'REFERENCED_RECORD'
    );
  }

  // Check constraint or invalid UUID / numeric overflow
  if (err.code === '23514' || err.code === '22P02' || err.code === '22003') {
    return new AppError('Invalid input value failed validation rules.', 400, 'INVALID_INPUT');
  }

  return null;
}

function notFoundMiddleware(req, res) {
  return res.status(404).json({
    success: false,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `Endpoint ${req.method} ${req.originalUrl} does not exist.`,
    },
  });
}

// Never expose database credentials, raw SQL text, or internal stack traces in responses.
function errorMiddleware(err, _req, res, _next) {
  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
    return res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: details[0]?.message || 'Please check the highlighted form fields.',
        details,
      },
    });
  }

  const pgMapped = mapPostgresError(err);
  const operational = pgMapped || (err instanceof AppError ? err : null);

  if (operational) {
    return res.status(operational.statusCode).json({
      success: false,
      error: {
        code: operational.code,
        message: operational.message,
        ...(operational.details ? { details: operational.details } : {}),
      },
    });
  }

  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({
      success: false,
      error: {
        code: 'FILE_TOO_LARGE',
        message: 'Uploaded file exceeds the 5 MB limit.',
      },
    });
  }

  if (process.env.NODE_ENV !== 'test') {
    console.error('[API ERROR]', err?.name, err?.message);
  }

  return res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected server error occurred. Your changes were not saved.',
    },
  });
}

module.exports = { notFoundMiddleware, errorMiddleware };
