import { supabaseAdmin } from '../config/supabase';
import ProlificService from './prolificService';
import logger from '../utils/logger';

type ProposeInput = { sessionId: string; userId: string; content: string };

export class SubmissionService {
  private prolific: ProlificService;
  constructor() {
    this.prolific = new ProlificService();
  }

  async propose({ sessionId, userId, content }: ProposeInput) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const trimmed = (content || '').trim();
    if (!trimmed) throw new Error('content is required');

    // Find a match row for the user in this session
    const { data: match, error: mErr } = await supabaseAdmin
      .from('matches')
      .select('id, participant_a, participant_b, is_bot_match, bot_id')
      .eq('session_id', sessionId)
      .or(`participant_a.eq.${userId},participant_b.eq.${userId}`)
      .single();
    if (mErr || !match) throw (mErr || new Error('Match not found'));

    // Determine receiver (counterpart human if present)
    const counterpart = match.participant_a === userId ? match.participant_b : match.participant_a;

    const isTesting = String(process.env.PROLIFIC_MOCK_MODE || '').toLowerCase() === 'true';

    // Create a new submission record
    const { data: submission, error: sErr } = await supabaseAdmin
      .from('study_submissions')
      .insert({
        session_id: sessionId,
        match_id: match.id,
        submitted_by: userId,
        received_by: counterpart ?? null,
        status: match.is_bot_match ? 'awaiting_review' : 'submitted',
        content: trimmed,
        testing: isTesting,
      })
      .select('*')
      .single();
    if (sErr) throw sErr;

    // Link enrollment -> submission
    await supabaseAdmin
      .from('session_enrollments')
      .update({ submission_id: submission.id })
      .eq('session_id', sessionId)
      .eq('user_id', userId);

    // If AI counterpart, auto-confirm and mark completion timestamp
    if (match.is_bot_match) {
      await this.markCompletedForParticipants(sessionId, [userId]);
    }

    // Build completion URL if session configured
    const completionUrl = await this.getCompletionUrlForSession(sessionId);
    return { submission, completionUrl };
  }

  async confirm(submissionId: string, userId: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const { data: sub, error } = await supabaseAdmin
      .from('study_submissions')
      .select('id, session_id, status, submitted_by, received_by')
      .eq('id', submissionId)
      .single();
    if (error || !sub) throw (error || new Error('Submission not found'));
    // Only counterpart can confirm
    if (sub.received_by && sub.received_by !== userId) {
      const err2 = new Error('Only the counterpart can confirm this submission');
      (err2 as any).status = 403;
      throw err2;
    }

    const now = new Date().toISOString();
    const { data: updated, error: uErr } = await supabaseAdmin
      .from('study_submissions')
      .update({ status: 'awaiting_review', updated_at: now })
      .eq('id', submissionId)
      .select('*')
      .single();
    if (uErr) throw uErr;

    await this.markCompletedForParticipants(sub.session_id, [sub.submitted_by, sub.received_by].filter(Boolean) as string[]);
    const completionUrl = await this.getCompletionUrlForSession(sub.session_id);
    return { submission: updated, completionUrl };
  }

  async reject(submissionId: string, userId: string, reason?: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const { data: sub, error } = await supabaseAdmin
      .from('study_submissions')
      .select('id, received_by')
      .eq('id', submissionId)
      .single();
    if (error || !sub) throw (error || new Error('Submission not found'));
    if (sub.received_by && sub.received_by !== userId) {
      const err2 = new Error('Only the counterpart can reject this submission');
      (err2 as any).status = 403;
      throw err2;
    }
    const now = new Date().toISOString();
    const { data: updated, error: uErr } = await supabaseAdmin
      .from('study_submissions')
      .update({ status: 'rejected', rejection_reason: reason || 'Rejected', updated_at: now })
      .eq('id', submissionId)
      .select('*')
      .single();
    if (uErr) throw uErr;
    return updated;
  }

  async listPending() {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const { data, error } = await supabaseAdmin
      .from('study_submissions')
      .select('*')
      .in('status', ['awaiting_review'])
      .order('created_at', { ascending: false });

    if (error) throw error;

    return data;
  }

  async adminApprove(submissionId: string, approverId?: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const db = supabaseAdmin!;
    const now = new Date().toISOString();
    const { data: sub, error } = await db
      .from('study_submissions')
      .update({ status: 'approved', approved_by: approverId || null, approved_at: now, updated_at: now })
      .eq('id', submissionId)
      .select('*, session_id')
      .single();
    if (error) throw error;

    // Optional: sync to Prolific if enrollment has submission id
    const { data: enrolls } = await db
      .from('session_enrollments')
      .select('id, prolific_submission_id')
      .eq('session_id', sub.session_id)
      .is('submission_id', sub.id);
    const canSync = this.prolific.isEnabled();
    if (canSync) {
      for (const e of enrolls || []) {
        if (e.prolific_submission_id) {
          try { await this.prolific.approveSubmission(e.prolific_submission_id); } catch {}
        }
      }
    }
    return sub;
  }

  async adminReject(submissionId: string, reason: string, approverId?: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const db = supabaseAdmin!;
    const now = new Date().toISOString();
    const { data, error } = await db
      .from('study_submissions')
      .update({ status: 'rejected', approved_by: approverId || null, rejection_reason: reason, updated_at: now })
      .eq('id', submissionId)
      .select('*, session_id, match_id')
      .single();
    if (error) throw error;

    // Sync rejection to Prolific
    const canSync = this.prolific.isEnabled();
    if (canSync && data.match_id) {
      // Find enrollments associated with this match to get their prolific submission IDs
      const { data: enrolls } = await db
        .from('session_enrollments')
        .select('id, prolific_submission_id')
        .eq('match_id', data.match_id);

      for (const e of enrolls || []) {
        if (e.prolific_submission_id) {
          try {
            await this.prolific.returnSubmission(e.prolific_submission_id, reason);
          } catch (prolificError) {
            logger.error(`Failed to return Prolific submission ${e.prolific_submission_id} for local submission ${submissionId}`, prolificError);
          }
        }
      }
    }

    return data;
  }

  async adminBulkApprove(submissionIds: string[], approverId?: string) {
    const results = await Promise.allSettled(
      submissionIds.map(id => this.adminApprove(id, approverId))
    );

    return results.map((result, index) => ({
      submissionId: submissionIds[index],
      status: result.status,
      value: result.status === 'fulfilled' ? result.value : (result.reason as Error).message,
    }));
  }

  async wipeTestingData() {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    // Delete testing data across tables
    const tables = ['study_jobs', 'study_submissions', 'matches', 'session_enrollments', 'experiment_sessions'];
    for (const t of tables) {
      // study_jobs/testing, study_submissions/testing, matches/testing, session_enrollments/testing, experiment_sessions/is_testing
      const col = t === 'experiment_sessions' ? 'is_testing' : 'testing';
      const { error } = await supabaseAdmin.from(t).delete().eq(col, true);
      if (error) logger.warn(`Error wiping testing data from ${t}: ${error.message}`);
    }
    return { message: 'Testing data wiped' };
  }

  private async markCompletedForParticipants(sessionId: string, userIds: string[]) {
    if (!userIds.length) return;
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const db = supabaseAdmin!;
    const now = new Date().toISOString();
    await db
      .from('session_enrollments')
      .update({ completed_at: now })
      .eq('session_id', sessionId)
      .in('user_id', userIds);
  }

  private async getCompletionUrlForSession(sessionId: string): Promise<string | undefined> {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const db = supabaseAdmin!;
    const { data: session } = await db
      .from('experiment_sessions')
      .select('prolific_completion_code, prolific_completion_url')
      .eq('id', sessionId)
      .single();
    if (!session) return undefined;
    const code = (session as any).prolific_completion_code as string | undefined;
    const url = (session as any).prolific_completion_url as string | undefined;
    if (url) return new ProlificService().normaliseCompletionUrl(url);
    if (code) return new ProlificService().buildCompletionUrl(code);
    return undefined;
  }
}

export default SubmissionService;
