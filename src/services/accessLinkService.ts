import crypto from 'crypto';
import { supabaseAdmin } from '../config/supabase';

export const AccessLinkService = {
  generateToken(bytes = 24) {
    return crypto.randomBytes(bytes).toString('base64url');
  },

  async createAccessLink(sessionId: string, userId: string, expiresAt: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const token = this.generateToken();
    const { data, error } = await supabaseAdmin
      .from('session_access_links')
      .insert({ session_id: sessionId, user_id: userId, token, expires_at: expiresAt })
      .select('*')
      .single();
    if (error) throw error;
    return data;
  },
};

export default AccessLinkService;

