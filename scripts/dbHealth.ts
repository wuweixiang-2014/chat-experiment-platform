import dotenv from 'dotenv';
import { supabaseAdmin } from '../src/config/supabase';

dotenv.config();

async function checkTable(name: string) {
  if (!supabaseAdmin) return { name, ok: false, error: 'no_admin_client' };
  const { error } = await supabaseAdmin.from(name).select('*', { count: 'exact', head: true }).limit(1);
  return { name, ok: !error, error: error?.message };
}

async function main() {
  const env = {
    hasUrl: !!process.env.SUPABASE_URL,
    hasAnon: !!process.env.SUPABASE_ANON_KEY,
    hasService: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
    hasDbUrl: !!process.env.SUPABASE_DB_URL || !!process.env.DATABASE_URL,
  };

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
  const results = [] as any[];
  for (const t of tables) {
    results.push(await checkTable(t));
  }

  const ok = env.hasUrl && env.hasAnon && env.hasService && results.every(r => r.ok);
  const report = { ok, env, tables: results };
  console.log(JSON.stringify(report, null, 2));
  if (!ok) process.exitCode = 2;
}

main().catch((e) => {
  console.error('dbHealth.ts fatal:', e?.message || e);
  process.exit(1);
});

