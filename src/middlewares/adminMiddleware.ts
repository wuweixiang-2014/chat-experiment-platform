import { Request, Response, NextFunction } from 'express';

export const adminMiddleware = async (req: Request, res: Response, next: NextFunction) => {
  const user = (req as any).user;

  // This middleware should run *after* authMiddleware, so user should exist.
  if (!user) {
    return res.status(401).json({ message: 'Authentication required.' });
  }

  if (user.app_metadata?.role !== 'admin' && user.user_metadata?.role !== 'admin') {
    return res.status(403).json({ message: 'Forbidden: Administrator access required.' });
  }

  next();
};