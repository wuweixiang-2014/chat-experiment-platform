# Supabase Setup

This folder contains the initial database schema for the interactive chat experiment platform.

## Prerequisites
- Supabase project created
- Supabase CLI installed (optional but recommended)
- Service role key stored only on the server (never in client code)

## Apply schema
Option A â€?with Supabase CLI (recommended):
- Copy `chat-experiment-platform/.env.example` to `.env` and fill values
- Run: `supabase db push` (from your project root configured with Supabase CLI)

Option B â€?with psql:
- `psql "$SUPABASE_DB_URL" -f chat-experiment-platform/supabase/schema.sql`

## Env vars
- `SUPABASE_URL`: Your Supabase project URL
- `SUPABASE_ANON_KEY`: Anon key for client and user-bound server requests
- `SUPABASE_SERVICE_ROLE_KEY`: Service role key (server only) for admin tasks
- `SESSION_LINK_GRACE_MINUTES`: Default grace time after chat end for link validity

## Whatâ€™s included
- Tables: `profiles`, `experiment_sessions`, `session_enrollments`, `session_access_links`, `matches`, `chat_messages`, `chatbot_avatars`, `email_templates`
- RLS policies tuned for participants vs admins (see `public.is_admin()`)
- Trigger to auto-create `profiles` on new `auth.users`
- Helper RPC `validate_session_access_link(token)` for exclusive login links
- Admin-only transcript view scaffolding (`chat_transcripts`) â€?access via RPC/server

## Notes
- Use server-side (service role) to issue session access links into `session_access_links` and set `expires_at` to `greatest(chat_end_at + post_end_link_valid_minutes, now())` (or your own policy).
- For matching: on timeout, insert a `matches` row with `is_bot_match=true` and `bot_id` set.
- Store email templates in `email_templates` (session-scoped or global).
- Query transcripts by joining `chat_messages` with `matches`, or use the provided view from server-side only.
- Prolific integration: sessions store `requires_prolific` plus `prolific_*` metadata and enrollments track `prolific_pid`, `prolific_submission_id`, and sync status for Prolific payouts.
## Next steps
- Wire your services/controllers to use `src/config/supabase.ts` clients
- Implement email flows to send reminder and magic links
- Add RPCs for admin queries as needed (e.g., filtered transcript export)







### New Tables & Columns
- experiment_sessions now tracks signup close, pairing window, study start/end, reward cents, AI participation percentage, AI latency, status, testing flags, and Prolific references.
- session_enrollments records arrival/pairing/completion timestamps, match/submission references, and testing flag.
- matches includes testing markers and chat window timestamps.
- study_submissions stores chat submissions with lifecycle status, Prolific submission ids, reviewer metadata, and testing indicator.
- study_jobs tracks scheduled automation actions per study.

After pulling changes run 
pm run db:apply (or supabase db push) to align your Supabase instance.
