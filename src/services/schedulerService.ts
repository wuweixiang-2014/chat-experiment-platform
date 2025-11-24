import MatchingService from './matchingService';
import logger from '../utils/logger';
import { supabaseAdmin } from '../config/supabase';

function envInt(name: string, def: number) {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : def;
}

export class SchedulerService {
  private timers: NodeJS.Timer[] = [];

  start() {
    // Pairing scheduler
    const pairEverySec = envInt('PAIRING_CRON_INTERVAL_SECONDS', 30);
    this.timers.push(setInterval(() => this.pairingTick().catch(() => {}), pairEverySec * 1000));

    // Submission reminder
    this.timers.push(setInterval(() => this.reminderTick().catch(() => {}), 60 * 1000));

    // Auto-fail and auto-approve
    this.timers.push(setInterval(() => this.autoFinalizeTick().catch(() => {}), 60 * 1000));
  }

  stop() {
    this.timers.forEach(t => clearInterval(t));
    this.timers = [];
  }

  private async pairingTick() {
    if (!supabaseAdmin) return;
    const now = new Date();
    const endCutoff = new Date(now.getTime() + 5_000); // within 5 seconds to end
    const { data: sessions } = await supabaseAdmin
      .from('experiment_sessions')
      .select('id, status')
      .in('status', ['published', 'pairing']) // Only consider studies that are ready for pairing
      .lte('study_start_at', now.toISOString()) // Study should have started
      .gte('study_end_at', endCutoff.toISOString()) // And not be about to end
      .order('study_start_at', { ascending: true });

    for (const s of sessions || []) {
      try { await MatchingService.startMatching(s.id); } catch {}
    }
  }

  private async reminderTick() {
    if (!supabaseAdmin) return;
    const minutesBefore = envInt('SUBMISSION_REMINDER_MINUTES_BEFORE_END', 5);
    const now = new Date();
    const start = new Date(now.getTime() + minutesBefore * 60_000);

    // Find sessions ending soon that have no submissions yet.
    const { data: sessions } = await supabaseAdmin
      .rpc('get_sessions_needing_reminder', {
        reminder_window_start: now.toISOString(),
        reminder_window_end: start.toISOString()
      });

    for (const s of sessions || []) {
      // Check if a reminder job has already been created for this session
      const { data: existingJob, error: jobError } = await supabaseAdmin
        .from('study_jobs')
        .select('id')
        .eq('session_id', s.id)
        .eq('job_type', 'submission_reminder')
        .limit(1);

      if (jobError || (existingJob && existingJob.length > 0)) continue;

      await supabaseAdmin.from('study_jobs').insert({
        job_type: 'submission_reminder',
        session_id: s.id,
        run_at: now.toISOString(),
        status: 'scheduled',
        testing: String(process.env.PROLIFIC_MOCK_MODE || '').toLowerCase() === 'true',
      });
    }
  }

  private async autoFinalizeTick() {
    if (!supabaseAdmin) return;
    const now = new Date();

    // 1. Auto-fail submissions for studies that have ended
    const { data: subsToFail, error: failErr } = await supabaseAdmin
      .rpc('get_submissions_to_auto_fail', { now_ts: now.toISOString() });

    if (failErr) logger.error('Error fetching submissions to auto-fail:', failErr);

    for (const sub of subsToFail || []) {
      await supabaseAdmin
        .from('study_submissions')
        .update({ status: 'auto_failed', updated_at: now.toISOString() })
        .eq('id', sub.id);
    }

    // 2. Auto-approve submissions for studies that ended more than a day ago
    const approveDelayHours = envInt('AUTO_APPROVE_DELAY_HOURS', 24);
    const approveCutoff = new Date(now.getTime() - approveDelayHours * 3600_000).toISOString();
    const { data: subsToApprove, error: approveErr } = await supabaseAdmin
      .rpc('get_submissions_to_auto_approve', { cutoff_ts: approveCutoff });

    if (approveErr) logger.error('Error fetching submissions to auto-approve:', approveErr);

    for (const sub of subsToApprove || []) {
      await supabaseAdmin
        .from('study_submissions')
        .update({ status: 'auto_approved', updated_at: now.toISOString() })
        .eq('id', sub.id);
    }
  }
}

export default SchedulerService;
