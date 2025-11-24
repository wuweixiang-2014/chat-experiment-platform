import dotenv from 'dotenv';
import yargs from 'yargs';
import { hideBin } from 'yargs/helpers';
import { supabaseAdmin } from '../src/config/supabase';

dotenv.config();

async function main() {
  if (!supabaseAdmin) throw new Error('SUPABASE_SERVICE_ROLE_KEY not configured');

  const argv = await yargs(hideBin(process.argv))
    .option('email', { type: 'string', demandOption: true, describe: 'Admin email' })
    .option('password', { type: 'string', demandOption: true, describe: 'Admin password' })
    .option('display', { type: 'string', default: 'Admin', describe: 'Display name' })
    .help()
    .parse();

  // Fallback to positional args: email password display
  const email = (argv.email as string) || (argv._[0] as string);
  const password = (argv.password as string) || (argv._[1] as string);
  const display = (argv.display as string) || ((argv._[2] as string) || 'Admin');

  if (!email || !password) {
    throw new Error('Missing required arguments: email, password');
  }

  // Try find existing user by listing (small projects OK)
  const { data: list, error: listErr } = await supabaseAdmin.auth.admin.listUsers();
  if (listErr) throw listErr;
  let user = list.users.find(u => (u.email || '').toLowerCase() === email.toLowerCase()) || null;

  if (!user) {
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: display },
      app_metadata: { role: 'admin' },
    });
    if (error) throw error;
    user = data.user;
    if (!user) throw new Error('Failed to create user');
    console.log(`Created user ${email} (${user.id})`);
  } else {
    console.log(`User already exists: ${email} (${user.id})`);
    const { data: updatedUser, error: updateUserError } = await supabaseAdmin.auth.admin.updateUserById(
      user.id,
      { app_metadata: { role: 'admin' } }
    );
    if (updateUserError) throw updateUserError;
  }

  // Promote to admin in profiles
  const { error: upErr } = await supabaseAdmin
    .from('profiles')
    .upsert({ id: user.id, email: user.email, display_name: display, role: 'admin' }, { onConflict: 'id' });
  if (upErr) throw upErr;
  console.log('Profile role set to admin.');
  console.log('Done.');
}

main().catch((e) => {
  console.error('Failed to initialize admin:', e.message || e);
  process.exit(1);
});