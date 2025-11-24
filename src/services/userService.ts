import { supabaseAdmin } from '../config/supabase';

type CreateUserInput = { email: string; password?: string; display_name?: string; role?: 'admin'|'participant' };

const UserService = {
  async createUser(userData: CreateUserInput) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');

    const { email, password, display_name, role } = userData;
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email,
      password, // optional; if omitted, Supabase sends invite for password set
      email_confirm: false,
      user_metadata: { display_name, role },
    });
    if (error) throw error;
    return data.user;
  },

  async deleteUser(userId: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (error) throw error;
    return true;
  },

  async getUserById(userId: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
    if (error) throw error;
    return data.user;
  },

  async getAllUsers() {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const { data, error } = await supabaseAdmin.auth.admin.listUsers();
    if (error) throw error;
    return data.users;
  },

  // Admin transcript query helper
  async getChatLogs(sessionId?: string, userId?: string, isBot?: string | boolean) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');

    let query = supabaseAdmin.from('chat_messages').select('*');
    if (sessionId) query = query.eq('session_id', sessionId);
    if (userId) query = query.or(`sender_user_id.eq.${userId},metadata->>counterpart_id.eq.${userId}`);
    if (typeof isBot !== 'undefined') {
      const flag = typeof isBot === 'string' ? isBot === 'true' : !!isBot;
      if (flag) query = query.eq('sender_type', 'bot'); else query = query.eq('sender_type', 'user');
    }

    const { data, error } = await query.order('created_at', { ascending: true });
    if (error) throw error;
    return data;
  },
};

export default UserService;
