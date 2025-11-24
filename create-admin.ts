import { createClient } from '@supabase/supabase-js';
import * as dotenv from 'dotenv';

// 加载 .env 文件中的环境变量
dotenv.config();

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const ADMIN_EMAIL = 'wwu178982@gmail.com'; // 您想要使用的管理员邮箱
const ADMIN_PASSWORD = 'w178u_w982'; // 请务必使用一个强密码

async function createAdminUser() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    console.error('Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in your .env file.');
    process.exit(1);
  }

  // 使用 Service Role Key 初始化客户端，这给予了我们管理员权限
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  console.log(`Attempting to create admin user: ${ADMIN_EMAIL}`);

  // 创建用户
  const { data: authData, error: authError } = await supabase.auth.admin.createUser({
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
    email_confirm: true, // 直接将邮箱标记为已验证
    user_metadata: {
      role: 'admin', // 关键：设置管理员角色
      display_name: 'Administrator',
    },
  });

  if (authError) {
    if (authError.message.includes('already registered')) {
        console.warn(`User ${ADMIN_EMAIL} already exists. Attempting to update role...`);
        const { data: { users }, error: listError } = await supabase.auth.admin.listUsers();
        if (listError) {
            console.error('Error listing users:', listError.message);
            return;
        }
        const existingUser = users.find(u => u.email === ADMIN_EMAIL);
        if (existingUser) {
            const { data: updatedUser, error: updateError } = await supabase.auth.admin.updateUserById(
                existingUser.id,
                { user_metadata: { ...existingUser.user_metadata, role: 'admin' } }
            );
            if (updateError) {
                console.error('Error updating user role:', updateError.message);
            } else {
                console.log(`Successfully granted admin role to ${updatedUser.user.email}!`);
            }
        }
    } else {
        console.error('Error creating admin user:', authError.message);
    }
    return;
  }

  console.log('Admin user created successfully!');
  console.log('Email:', authData.user.email);
  console.log('Role:', authData.user.user_metadata.role);
}

createAdminUser();
