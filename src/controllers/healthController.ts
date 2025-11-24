import { Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';

export class HealthController {
  public async db(req: Request, res: Response): Promise<void> {
    const env = {
      hasUrl: !!process.env.SUPABASE_URL,
      hasAnon: !!process.env.SUPABASE_ANON_KEY,
      hasService: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
    };
    const checks: Array<{ name: string; ok: boolean; error?: string }> = [];

    async function checkTable(name: string) {
      if (!supabaseAdmin) return checks.push({ name, ok: false, error: 'no_admin_client' });
      const { error } = await supabaseAdmin.from(name).select('*', { count: 'exact', head: true }).limit(1);
      checks.push({ name, ok: !error, error: error?.message });
    }

    const tables = [
      'experiment_sessions',
      'session_enrollments',
      'session_access_links',
      'matches',
      'chat_messages',
      'chatbot_avatars',
      'email_templates',
      'profiles',
    ];
    for (const t of tables) {
      await checkTable(t);
    }
    const ok = env.hasUrl && env.hasAnon && env.hasService && checks.every(c => c.ok);
    res.status(ok ? 200 : 500).json({ ok, env, tables: checks, time: new Date().toISOString() });
  }
}

export default new HealthController();

