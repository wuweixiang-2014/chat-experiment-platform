import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import yargs from 'yargs';
import { hideBin } from 'yargs/helpers';

dotenv.config();

async function main() {
  const argv = await yargs(hideBin(process.argv))
    .option('url', { type: 'string', describe: 'Postgres connection URL (overrides env)' })
    .help()
    .parse();

  const url = (argv.url as string) || process.env.SUPABASE_DB_URL || process.env.DATABASE_URL;
  if (!url) {
    const hint = [
      'Missing SUPABASE_DB_URL (or DATABASE_URL).',
      'This must be a direct Postgres connection string, NOT SUPABASE_URL.',
      'Example:',
      '  postgresql://postgres:YOUR-PASSWORD@db.YOUR-REF.supabase.co:5432/postgres',
      'You can also pass it explicitly:',
      '  npm run db:apply -- --url="postgresql://..."',
    ].join('\n');
    throw new Error(hint);
  }
  const schemaPath = path.resolve(__dirname, '..', 'supabase', 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf-8');
  const client = new Client({ connectionString: url, ssl: /supabase\.co/.test(url) ? { rejectUnauthorized: false } : undefined });
  await client.connect();
  try {
    await client.query('begin');
    await client.query(sql);
    await client.query('commit');
    console.log('Schema applied successfully');
  } catch (e: any) {
    await client.query('rollback');
    console.error('Failed to apply schema:', e?.message || e);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error('applySchema.ts fatal:', e?.message || e);
  process.exit(1);
});
