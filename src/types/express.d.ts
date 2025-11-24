import { User } from '@supabase/supabase-js';

// This declaration merging allows us to add a 'user' property to the Express Request object.
// It ensures that after the authMiddleware runs, we have type-safe access to the user.
declare global {
  namespace Express {
    export interface Request {
      user?: User;
    }
  }
}