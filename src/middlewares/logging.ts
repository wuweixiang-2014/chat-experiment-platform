import { NextFunction, Request, Response } from 'express';
import logger from '../utils/logger';

function redact(obj: any): any {
  try {
    const clone = JSON.parse(JSON.stringify(obj ?? {}));
    const keys = ['password', 'pass', 'token', 'authorization'];
    for (const k of keys) {
      if (k in clone) clone[k] = '***';
    }
    return clone;
  } catch {
    return {};
  }
}

export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const start = Date.now();
  const { method, originalUrl } = req;
  const safeBody = redact(req.body);
  const safeQuery = redact(req.query);
  logger.debug(`[REQ] ${method} ${originalUrl} body=${JSON.stringify(safeBody)} query=${JSON.stringify(safeQuery)}`);
  res.on('finish', () => {
    const ms = Date.now() - start;
    logger.info(`[RES] ${method} ${originalUrl} -> ${res.statusCode} (${ms}ms)`);
  });
  next();
}

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  const status = typeof err?.status === 'number' ? err.status : 500;
  const message = err instanceof Error ? err.message : (typeof err === 'object' ? JSON.stringify(err) : String(err));
  const stack = err?.stack;
  logger.error('[ERR] ' + message, { status, stack });
  res.status(status).json({ message, status, error: process.env.NODE_ENV === 'production' ? undefined : { stack } });
}
