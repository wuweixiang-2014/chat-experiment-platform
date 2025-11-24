-- Supabase schema for interactive chat experiment platform
-- Run with: supabase db push (preferred) or psql

-- Extensions
create extension if not exists pgcrypto;

-- Enums
do $$ begin
  create type enrollment_status as enum ('pending_verification','confirmed','cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type study_status as enum ('draft','unpublished','published','pairing','active','finalizing','ended');
exception when duplicate_object then null; end $$;

do $$ begin
  create type submission_status as enum ('pending','submitted','awaiting_review','approved','rejected','auto_failed','auto_approved');
exception when duplicate_object then null; end $$;

do $$ begin
  create type message_sender_type as enum ('user','bot');
exception when duplicate_object then null; end $$;
-- Tables
-- Profiles, tied to auth.users
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique,
  display_name text,
  avatar_url text,
  role text check (role in ('admin','participant')) default 'participant',
  prolific_pid text unique,
  created_at timestamptz not null default now()
);

do $$ begin
  alter table public.profiles add column if not exists prolific_pid text;
exception when duplicate_column then null; end $$;
-- Experiment sessions and timing
create table if not exists public.experiment_sessions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  timezone text default 'UTC',
  capacity int default 0,
  signup_open_at timestamptz,
  match_start_at timestamptz,
  chat_start_at timestamptz,
  chat_end_at timestamptz,
  reminder_minutes_before_start int default 30,
  post_end_link_valid_minutes int default 10,
  matching_timeout_seconds int default 60,
  allow_bot_fallback boolean default true,
  requires_prolific boolean default false,
  prolific_study_id text,
  prolific_completion_code text,
  prolific_completion_url text,
  prolific_study_config jsonb default '{}'::jsonb,
  prolific_filters jsonb default '{}'::jsonb,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  signup_close_at timestamptz default date_trunc('hour', now() + interval '7 days'),
  pairing_open_at timestamptz default date_trunc('hour', now() + interval '8 days'),
  study_start_at timestamptz default date_trunc('minute', now() + interval '8 days 10 minutes'),
  study_end_at timestamptz default date_trunc('minute', now() + interval '8 days 30 minutes'),
  reward_cents int default 0,
  ai_participation_percent int default 0,
  ai_reply_latency_seconds int default 5,
  status study_status default 'draft',
  prolific_draft_id text,
  prolific_submission_link text,
  is_testing boolean default false,
  estimated_completion_minutes int default 10,
  published_at timestamptz,
  last_prolific_sync_at timestamptz,
  testing_notes text
);

-- Chatbot avatar configurations
create table if not exists public.chatbot_avatars (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  tone text, -- e.g., "friendly", "formal"
  reply_latency_ms_min int default 200,
  reply_latency_ms_max int default 1200,
  model_config jsonb default '{}'::jsonb,
  active boolean default true,
  created_at timestamptz not null default now()
);

-- Session enrollments (per user)
create table if not exists public.session_enrollments (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.experiment_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  prolific_pid text,
  prolific_study_id text,
  prolific_submission_id text,
  prolific_status text,
  prolific_synced_at timestamptz,
  status enrollment_status not null default 'pending_verification',
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (session_id, user_id)
);

-- Pre-auth exclusive access links (magic links) per session
create table if not exists public.session_access_links (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.experiment_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique, -- store opaque token (sufficiently random)
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- Matches: user-user or user-bot
create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.experiment_sessions(id) on delete cascade,
  participant_a uuid not null references auth.users(id) on delete cascade,
  participant_b uuid references auth.users(id) on delete set null,
  is_bot_match boolean not null default false,
  bot_id uuid references public.chatbot_avatars(id) on delete set null,
  matched_at timestamptz not null default now(),
  unique (session_id, participant_a),
  unique (session_id, participant_b)
);

-- Chat messages
create table if not exists public.chat_messages (
  id bigserial primary key,
  session_id uuid not null references public.experiment_sessions(id) on delete cascade,
  match_id uuid not null references public.matches(id) on delete cascade,
  sender_type message_sender_type not null,
  sender_user_id uuid references auth.users(id) on delete set null,
  bot_id uuid references public.chatbot_avatars(id) on delete set null,
  content text not null,
  metadata jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Email templates (customizable per session or global)
create table if not exists public.email_templates (
  id uuid primary key default gen_random_uuid(),
  key text not null, -- e.g., 'reminder', 'invite', 'activation'
  session_id uuid references public.experiment_sessions(id) on delete cascade,
  subject_template text not null,
  body_template text not null,
  created_at timestamptz not null default now()
  -- Uniqueness handled via indexes below
);

-- Ensure per-session uniqueness for a given key
create unique index if not exists uq_email_templates_key_session
  on public.email_templates (key, session_id);

-- Ensure at most one global template (session_id is null) per key
create unique index if not exists uq_email_templates_key_global
  on public.email_templates (key) where session_id is null;

-- Indices
create index if not exists idx_enrollments_user on public.session_enrollments(user_id);
create index if not exists idx_enrollments_session on public.session_enrollments(session_id);
create index if not exists idx_access_links_token on public.session_access_links(token);
create index if not exists idx_matches_session on public.matches(session_id);
create index if not exists idx_messages_session_match on public.chat_messages(session_id, match_id);
create index if not exists idx_profiles_prolific_pid on public.profiles(prolific_pid) where prolific_pid is not null;
create index if not exists idx_sessions_prolific_study on public.experiment_sessions(prolific_study_id) where prolific_study_id is not null;
create index if not exists idx_enrollments_prolific_pid on public.session_enrollments(prolific_pid) where prolific_pid is not null;
create index if not exists idx_enrollments_prolific_submission on public.session_enrollments(prolific_submission_id) where prolific_submission_id is not null;

-- Helper function to detect admin
create or replace function public.is_admin() returns boolean
language sql stable
security definer
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  );
$$;

-- Profile bootstrap trigger on new auth.users
create or replace function public.handle_new_user() returns trigger as $$
begin
  insert into public.profiles (id, email, display_name, role, prolific_pid)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)),
    'participant',
    new.raw_user_meta_data->>'prolific_pid'
  )
  on conflict (id) do nothing;
  return new;
end ;
$$ language plpgsql security definer;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- RLS
alter table public.profiles enable row level security;
alter table public.experiment_sessions enable row level security;
alter table public.chatbot_avatars enable row level security;
alter table public.session_enrollments enable row level security;
alter table public.session_access_links enable row level security;
alter table public.matches enable row level security;
alter table public.chat_messages enable row level security;
alter table public.email_templates enable row level security;

-- Profiles policies
create policy profiles_select_self on public.profiles
  for select using (auth.uid() = id or public.is_admin());
create policy profiles_update_self on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);
create policy profiles_admin_all on public.profiles
  for all using (public.is_admin());

-- Sessions policies
create policy sessions_select_all_auth on public.experiment_sessions
  for select using (true); -- Allow all authenticated users to see sessions, can be refined later

-- Admins can do anything
create policy sessions_admin_all on public.experiment_sessions
  for all using (public.is_admin()) with check (public.is_admin());

-- IMPORTANT: Allow backend services (using service_role) to bypass RLS completely
create policy sessions_service_role_all on public.experiment_sessions
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');

-- Chatbot avatars policies
create policy avatars_select_active on public.chatbot_avatars
  for select using (active = true or public.is_admin());
create policy avatars_admin_write on public.chatbot_avatars
  for all using (public.is_admin());

-- Enrollments policies
create policy enrollments_owner_rw on public.session_enrollments
  for select using (auth.uid() = user_id or public.is_admin());
create policy enrollments_owner_insert on public.session_enrollments
  for insert with check (auth.uid() = user_id);
create policy enrollments_admin_all on public.session_enrollments
  for all using (public.is_admin());

-- Access links policies (server-managed; hide from users)
create policy access_links_admin_all on public.session_access_links
  for all using (public.is_admin());
-- Allow selecting own non-sensitive existence (optional). Keep disabled for stricter privacy.

-- Matches policies
create policy matches_participant_select on public.matches
  for select using (
    public.is_admin() or auth.uid() = participant_a or auth.uid() = participant_b
  );
create policy matches_admin_all on public.matches
  for all using (public.is_admin());

-- Chat messages policies
create policy messages_participant_select on public.chat_messages
  for select using (
    public.is_admin() or exists (
      select 1 from public.matches m
      where m.id = chat_messages.match_id
        and (m.participant_a = auth.uid() or m.participant_b = auth.uid())
    )
  );

create policy messages_participant_insert on public.chat_messages
  for insert with check (
    sender_type = 'user' and sender_user_id = auth.uid() and exists (
      select 1 from public.matches m
      where m.id = chat_messages.match_id
        and (m.participant_a = auth.uid() or m.participant_b = auth.uid())
    )
  );

create policy messages_admin_all on public.chat_messages
  for all using (public.is_admin());

-- Email templates policies
create policy email_templates_select_auth on public.email_templates
  for select using (auth.role() = 'authenticated' or public.is_admin());
create policy email_templates_admin_write on public.email_templates
  for all using (public.is_admin());

-- Admin-friendly transcript view
create or replace view public.chat_transcripts as
  select
    msg.id as message_id,
    msg.created_at,
    msg.session_id,
    msg.match_id,
    msg.sender_type,
    msg.sender_user_id,
    msg.bot_id,
    msg.content,
    msg.metadata,
    m.participant_a as user_a_id,
    m.participant_b as user_b_id,
    m.is_bot_match,
    m.bot_id as match_bot_id
  from public.chat_messages msg
  join public.matches m on m.id = msg.match_id;

-- Restrict view to admins only
alter view public.chat_transcripts set (security_invoker = false);
grant select on public.chat_transcripts to authenticated;
revoke select on public.chat_transcripts from authenticated;
-- Above ensures no default access; add policy via function:
create or replace function public.can_read_chat_transcripts() returns boolean
language sql stable as $$ select public.is_admin(); $$;

-- RLS for views is not supported; guard via RPC wrappers if needed.

-- Helpful RPCs
create or replace function public.validate_session_access_link(p_token text)
returns table (
  session_id uuid,
  user_id uuid,
  is_valid boolean
) language plpgsql security definer as $$
declare
  rec record;
  sess record;
begin
  select * into rec from public.session_access_links
  where token = p_token
  limit 1;

  if not found then
    return query select null::uuid, null::uuid, false;
    return;
  end if;

  select * into sess from public.experiment_sessions where id = rec.session_id;

  if now() <= coalesce(sess.chat_end_at, now()) + make_interval(mins => sess.post_end_link_valid_minutes)
     and rec.expires_at > now() then
    return query select rec.session_id, rec.user_id, true;
  else
    return query select rec.session_id, rec.user_id, false;
  end if;
end ;
$$;

-- Grants
grant usage on schema public to anon, authenticated;
grant select on public.chatbot_avatars, public.experiment_sessions to authenticated;

-- Done





do $$ begin
  alter table public.experiment_sessions alter column signup_open_at set default date_trunc('hour', now());
exception when duplicate_column then null; end $$;

do $$ begin
  alter table public.experiment_sessions alter column match_start_at set default date_trunc('hour', now() + interval '8 days');
exception when duplicate_column then null; end $$;

do $$ begin
  alter table public.experiment_sessions alter column chat_start_at set default date_trunc('minute', now() + interval '8 days 10 minutes');
exception when duplicate_column then null; end $$;

do $$ begin
  alter table public.experiment_sessions alter column chat_end_at set default date_trunc('minute', now() + interval '8 days 30 minutes');
exception when duplicate_column then null; end $$;

do $$ begin
  alter table public.session_enrollments add column if not exists testing boolean default false;
exception when duplicate_column then null; end $$;

do $$ begin
  alter table public.session_enrollments add column if not exists arrived_at timestamptz;
exception when duplicate_column then null; end $$;

do $$ begin
  alter table public.session_enrollments add column if not exists paired_at timestamptz;
exception when duplicate_column then null; end $$;

do $$ begin
  alter table public.session_enrollments add column if not exists completed_at timestamptz;
exception when duplicate_column then null; end $$;

do $$ begin
  alter table public.session_enrollments add column if not exists match_id uuid references public.matches(id) on delete set null;
exception when duplicate_column then null; end $$;

do $$ begin
  alter table public.matches add column if not exists testing boolean default false;
exception when duplicate_column then null; end $$;

do $$ begin
  alter table public.matches add column if not exists chat_started_at timestamptz;
exception when duplicate_column then null; end $$;

do $$ begin
  alter table public.matches add column if not exists chat_closed_at timestamptz;
exception when duplicate_column then null; end $$;

create table if not exists public.study_submissions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.experiment_sessions(id) on delete cascade,
  match_id uuid references public.matches(id) on delete set null,
  submitted_by uuid references auth.users(id) on delete set null,
  received_by uuid references auth.users(id) on delete set null,
  status submission_status not null default 'pending',
  content text,
  metadata jsonb default '{}'::jsonb,
  prolific_submission_id text,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  rejection_reason text,
  testing boolean default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$ begin
  alter table public.session_enrollments add column if not exists submission_id uuid references public.study_submissions(id) on delete set null;
exception when duplicate_column then null; end $$;

create table if not exists public.study_jobs (
  id uuid primary key default gen_random_uuid(),
  job_type text not null,
  session_id uuid references public.experiment_sessions(id) on delete cascade,
  run_at timestamptz not null default now(),
  status text default 'scheduled',
  payload jsonb default '{}'::jsonb,
  testing boolean default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_study_submissions_session on public.study_submissions(session_id);
create index if not exists idx_study_submissions_match on public.study_submissions(match_id);
create index if not exists idx_study_submissions_status on public.study_submissions(status);
create index if not exists idx_study_jobs_session on public.study_jobs(session_id);
create index if not exists idx_study_jobs_run_at on public.study_jobs(run_at);
