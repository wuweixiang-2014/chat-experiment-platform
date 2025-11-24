/// <reference path="./types/express.d.ts" />

import express from 'express';
import bodyParser from 'body-parser';
import cors from 'cors';
import path from 'path';
import { supabaseAdmin } from './config/supabase';
import { requestLogger, errorHandler } from './middlewares/logging';
import adminRoutes from './routes/adminRoutes';
import authRoutes from './routes/authRoutes';
import chatRoutes from './routes/chatRoutes';
import sessionRoutes from './routes/sessionRoutes';
import healthRoutes from './routes/healthRoutes';
import SchedulerService from './services/schedulerService';
import logger from './utils/logger';

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(requestLogger);

// Supabase is configured via env in src/config/supabase.ts when imported by services

// Routes
app.use('/api', authRoutes); // Public routes like login/signup should come first
app.use('/api', adminRoutes); // Protected admin routes
app.use('/api', chatRoutes);
app.use('/api', sessionRoutes);
app.use('/api', healthRoutes);

// Public config endpoint to help client-side Supabase initialize
app.get('/api/public/supabase-config', (_req, res) => {
  res.json({
    url: process.env.SUPABASE_URL || '',
    anonKey: process.env.SUPABASE_ANON_KEY || '',
  });
});

// Public enrollment link for Prolific portal or active studies
app.get('/api/public/enroll', async (_req, res) => {
  try {
    const envUrl = process.env.PROLIFIC_ENROLL_URL || process.env.PROLIFIC_ENROLL_PORTAL || '';
    if (envUrl) return res.json({ url: envUrl });

    if (!supabaseAdmin) return res.json({});
    const now = new Date().toISOString();
    const { data, error } = await supabaseAdmin
      .from('experiment_sessions')
      .select('id, title, prolific_submission_link, prolific_study_id, chat_start_at')
      .eq('requires_prolific', true)
      .gt('chat_start_at', now)
      .order('chat_start_at', { ascending: true })
      .limit(5);
    if (error) throw error;
    const studies = (data || []).map(s => ({
      id: s.id,
      title: (s as any).title,
      link: (s as any).prolific_submission_link || null,
      study_id: (s as any).prolific_study_id || null,
    }));
    res.json({ studies });
  } catch (err: any) {
    const message = err?.message || String(err);
    logger.error('[public/enroll] failed', { message });
    res.status(500).json({ message });
  }
});

// Serve static assets from /public
const publicDir = path.resolve(__dirname, '..', 'public');
app.use(express.static(publicDir));

// Web entry pages
app.get('/', (_req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.get('/admin', (_req, res) => {
  res.sendFile(path.join(publicDir, 'admin.html'));
});

app.get('/admin/dashboard', (_req, res) => {
  res.sendFile(path.join(publicDir, 'admin-dashboard.html'));
});

app.get('/db-health.html', (_req, res) => {
  res.sendFile(path.join(publicDir, 'db-health.html'));
});

app.get('/auth/callback', (_req, res) => {
  res.sendFile(path.join(publicDir, 'auth-callback.html'));
});

// Error handler (must be last)
app.use(errorHandler);

// Start the server (skip during Jest tests)
if (!process.env.JEST_WORKER_ID) {
  app.listen(PORT, () => {
    logger.info(`Server is running on http://localhost:${PORT}`);
  });

  // Start background scheduler unless explicitly disabled
  const disableScheduler = String(process.env.DISABLE_SCHEDULER || '').toLowerCase() === 'true';
  if (!disableScheduler) {
    try {
      const scheduler = new SchedulerService();
      scheduler.start();
      logger.info('[scheduler] started');
    } catch (err) {
      logger.warn('[scheduler] failed to start', err);
    }
  }
}

export default app;
