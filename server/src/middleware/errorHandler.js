import { ZodError } from 'zod';
import { ServiceError } from '../services/guardrails.js';

export function errorHandler(err, req, res, _next) {
  if (res.headersSent) {
    return res.end();
  }

  if (err instanceof ServiceError) {
    return res.status(err.status).json(err.toJSON());
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      ok: false,
      errorCode: 'VALIDATION_ERROR',
      message: err.issues[0]?.message || 'Request validation failed.',
      details: err.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
    });
  }

  if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400)) {
    return res.status(400).json({
      ok: false,
      errorCode: 'INVALID_JSON',
      message: 'Request body contains invalid JSON.',
    });
  }

  if (err?.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return res.status(409).json({
      ok: false,
      errorCode: 'DUPLICATE_KEY',
      message: `A record with that ${field} already exists.`,
    });
  }

  if (err?.name === 'ValidationError') {
    return res.status(400).json({
      ok: false,
      errorCode: 'SCHEMA_VALIDATION_ERROR',
      message: err.message,
    });
  }

  console.error('[Server Error]', err);
  return res.status(500).json({
    ok: false,
    errorCode: 'INTERNAL_ERROR',
    message:
      process.env.NODE_ENV === 'production'
        ? 'An unexpected server error occurred.'
        : err?.message || 'Internal server error.',
  });
}