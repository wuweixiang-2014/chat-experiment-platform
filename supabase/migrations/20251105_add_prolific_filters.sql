-- Migration: add prolific_filters column to experiment_sessions
-- Run with: supabase db push (after linking your project), or paste in Supabase SQL editor.

alter table if exists public.experiment_sessions
  add column if not exists prolific_filters jsonb default '{}'::jsonb;

-- Verify
-- select column_name, data_type, column_default
-- from information_schema.columns
-- where table_schema = 'public' and table_name = 'experiment_sessions' and column_name = 'prolific_filters';

