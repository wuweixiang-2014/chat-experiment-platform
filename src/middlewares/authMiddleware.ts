import { Request, Response, NextFunction } from 'express';
import { supabaseClient } from '../config/supabase';

export const authMiddleware = async (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Unauthorized: No token provided or malformed header.' });
  }

  const token = authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ message: 'Unauthorized: Token is missing.' });
  }

  // Use the public Supabase client to verify the user's JWT
  const { data: { user }, error } = await supabaseClient.auth.getUser(token);

  if (error || !user) {
    return res.status(401).json({ message: 'Unauthorized: Invalid or expired token.', detail: error?.message });
  }

  // Attach user to the request object for downstream controllers
  (req as any).user = user;

  next();
};