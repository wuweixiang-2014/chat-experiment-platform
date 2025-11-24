import { supabaseAdmin } from '../config/supabase';
import ProlificService, { ProlificCreateStudyInput } from './prolificService';
import logger from '../utils/logger';

export type CreateStudyInput = {
  title: string; // Study Subject
  description: string; // Study Description
  capacity: number; // # of participants
  reward_cents: number; // Per study rewards
  ai_participation_percent: number; // Percentage of user that chat with an AI
  ai_reply_latency_seconds: number; // AI reply latency
  estimated_completion_minutes?: number;
  signup_open_at?: string; // Sign up starting date
  signup_close_at?: string; // Sign up completion date
  pairing_open_at?: string; // Study paring time
  study_start_at?: string; // Study starting time
  study_end_at?: string; // Study end time
  is_testing?: boolean;
  // Prolific related fields
  requires_prolific?: boolean;
  prolific_completion_code?: string;
  prolific_completion_actions?: string[]; // Prolific actions for the completion code, defaults to ManuallyReview
  prolific_completion_url?: string;
  prolific_filters?: Record<string, any>;
  prolific_study_config?: Record<string, any>;
};

export class SessionService {
  private prolificService: ProlificService;

  private readonly prolificWorkspaceId: string | undefined;

  constructor() {
    this.prolificService = new ProlificService();
    this.prolificWorkspaceId = process.env.PROLIFIC_WORKSPACE_ID;
  }

  async createSession(sessionData: CreateStudyInput) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');

    // Generate a completion code if one is not provided.
    if (!sessionData.prolific_completion_code) {
      sessionData.prolific_completion_code = `C${Math.random().toString(36).substring(2, 10)}`.toUpperCase();
    }

    // 1. Create the session in our database first.
    const dbPayload = { ...sessionData } as any;
    dbPayload.requires_prolific = true;
    if (sessionData.prolific_filters && typeof sessionData.prolific_filters === 'object') {
      dbPayload.prolific_filters = sessionData.prolific_filters;
    }

    try {
      const { data, error } = await supabaseAdmin
        .from('experiment_sessions')
        .insert(dbPayload)
        .select('*')
        .single();
      if (error) throw error;

      // 2. If successful, create a draft study on Prolific.
      if (this.prolificService.isEnabled()) {
        const origin = process.env.PUBLIC_BASE_URL || process.env.PUBLIC_ORIGIN;
        // Prolific requires https external_study_url; if not https, skip creating on Prolific and warn
        let externalUrl: string | null = null;
        try {
          const builtUrl = new URL(`/study/${data.id}`, origin);
          if (builtUrl.protocol !== 'https:') {
            logger.warn('Skipping Prolific draft: external_study_url must be https', { origin });
          } else if (['localhost', '127.0.0.1', '::1'].includes(builtUrl.hostname)) {
            logger.warn('Skipping Prolific draft: external_study_url cannot use localhost/loopback host', { origin });
          } else {
            const placeholderQuery = 'PROLIFIC_PID={{%PROLIFIC_PID%}}&STUDY_ID={{%STUDY_ID%}}&SESSION_ID={{%SESSION_ID%}}';
            externalUrl = `${builtUrl.toString()}?${placeholderQuery}`;
          }
        } catch {
          logger.warn('Skipping Prolific draft: invalid PUBLIC_BASE_URL', { origin });
        }
        // Build completion_codes as an array of objects per Prolific API spec
        const completionCodesArray = sessionData.prolific_completion_code
          ? [{
              code: sessionData.prolific_completion_code,
              actions: Array.isArray(sessionData.prolific_completion_actions) && sessionData.prolific_completion_actions.length
                ? sessionData.prolific_completion_actions
                : ['ManuallyReview'],
            }]
          : undefined;

        const prolificPayload: ProlificCreateStudyInput = {
          name: sessionData.title,
          description: sessionData.description,
          total_available_places: sessionData.capacity,
          reward: Number((sessionData.reward_cents / 100).toFixed(2)),
          estimated_completion_time: sessionData.estimated_completion_minutes,
          external_study_url: externalUrl || undefined,
          device_compatibility: ['desktop'],
          prolific_id_option: 'url_parameters',
          completion_option: 'code',
          completion_code: sessionData.prolific_completion_code,
          filters: sessionData.prolific_filters && typeof sessionData.prolific_filters === 'object' ? sessionData.prolific_filters : undefined,
        };
        // Do not send workspace_id unless required by your Prolific account settings

        try {
          if (!externalUrl) {
            // Cannot create on Prolific without https URL
            return { ...data, warning: 'Local study created, but Prolific draft skipped: external_study_url must be public HTTPS (not localhost). Set PUBLIC_BASE_URL to an accessible https domain.' };
          }

          const prolificStudy = await this.prolificService.createStudy(prolificPayload);

          // 3. Update our session record with the Prolific draft ID and config.
          const { data: updatedData, error: updateError } = await supabaseAdmin
            .from('experiment_sessions')
            .update({
              prolific_draft_id: prolificStudy.id,
              prolific_study_config: prolificStudy,
              last_prolific_sync_at: new Date().toISOString(),
            })
            .eq('id', data.id)
            .select('*')
            .single();

          if (updateError) {
            logger.error(`Failed to update session ${data.id} with Prolific draft ID ${prolificStudy.id}`, updateError);
            return data;
          }
          return updatedData;
        } catch (prolificError) {
          logger.error(`Failed to create Prolific draft for session ${data.id}. The session is created locally but not on Prolific.`, prolificError);
          return { ...data, warning: 'Local study created, but failed to create Prolific draft.' };
        }
      }

      return data;
    } catch (e: any) {
      const detail = e?.message || e?.error_description || e?.hint || JSON.stringify(e);
      throw new Error(`supabase insert experiment_sessions failed: ${detail}`);
    }
  }

  async getProlificStudies() {
    if (!this.prolificService.isEnabled()) {
      return { studies: [], warning: 'Prolific service is not enabled.' };
    }
    try {
      const prolificData = await this.prolificService.listStudies();
      return { studies: prolificData.results };
    } catch (prolificError) {
      logger.error('Failed to fetch studies from Prolific.', prolificError);
      return { studies: [], warning: 'Failed to fetch studies from Prolific.' };
    }
  }

  async publishStudy(draftId: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    if (!this.prolificService.isEnabled()) {
      throw new Error('Prolific service is not enabled.');
    }

    // 1. Publish the study on Prolific
    const publishedStudy = await this.prolificService.publishStudy(draftId);

    // 2. Update our local database record
    const { data: updatedSession, error } = await supabaseAdmin
      .from('experiment_sessions')
      .update({
        status: 'published',
        prolific_study_id: publishedStudy.id, // This is the final, published study ID
        prolific_draft_id: null, // Clear the draft ID
        prolific_study_config: publishedStudy,
        published_at: new Date().toISOString(),
        last_prolific_sync_at: new Date().toISOString(),
      })
      .eq('prolific_draft_id', draftId) // Find the local study by its draft ID
      .select('*')
      .single();

    if (error) {
      throw new Error(`Study published on Prolific (ID: ${publishedStudy.id}), but failed to update local DB: ${error.message}`);
    }
    return updatedSession;
  }

  async startSession(sessionId: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const now = new Date().toISOString();
    const { data, error } = await supabaseAdmin
      .from('experiment_sessions')
      .update({ match_start_at: now })
      .eq('id', sessionId)
      .select('*')
      .single();
    if (error) throw error;
    return data;
  }

  async endSession(sessionId: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const now = new Date().toISOString();
    const { error } = await supabaseAdmin
      .from('experiment_sessions')
      .update({ chat_end_at: now })
      .eq('id', sessionId);
    if (error) throw error;
  }

  async getSession(sessionId: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const { data, error } = await supabaseAdmin
      .from('experiment_sessions')
      .select('*')
      .eq('id', sessionId)
      .single();
    if (error) throw error;
    return data;
  }

  async getSessionStatusForUser(sessionId: string, userId: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');

    // 1. Fetch session, enrollment, and match in parallel
    const [sessionRes, enrollmentRes, matchRes] = await Promise.all([
      supabaseAdmin.from('experiment_sessions').select('*').eq('id', sessionId).single(),
      supabaseAdmin.from('session_enrollments').select('*').eq('session_id', sessionId).eq('user_id', userId).single(),
      supabaseAdmin.from('matches').select('*').eq('session_id', sessionId).or(`participant_a.eq.${userId},participant_b.eq.${userId}`).single(),
    ]);

    if (sessionRes.error || !sessionRes.data) {
      const err = new Error('Study session not found');
      (err as any).status = 404;
      throw err;
    }
    const session = sessionRes.data;

    if (enrollmentRes.error || !enrollmentRes.data) {
      const err = new Error('You are not enrolled in this study session');
      (err as any).status = 403;
      throw err;
    }
    const enrollment = enrollmentRes.data;

    // 2. Record user attendance if they arrive after pairing opens and haven't been marked yet
    const now = new Date();
    const pairingOpenAt = session.pairing_open_at ? new Date(session.pairing_open_at) : null;

    if (pairingOpenAt && now >= pairingOpenAt && !enrollment.arrived_at) {
      const { data: updatedEnrollment, error: updateError } = await supabaseAdmin
        .from('session_enrollments')
        .update({ arrived_at: now.toISOString() })
        .eq('id', enrollment.id)
        .select('*')
        .single();

      if (updateError) {
        logger.warn(`Failed to mark arrival for enrollment ${enrollment.id}`, updateError);
      } else {
        // Use the updated enrollment data for the response
        enrollmentRes.data = updatedEnrollment;
      }
    }

    // 3. Consolidate and return the status object
    return {
      study: {
        id: session.id,
        title: session.title,
        description: session.description,
        status: session.status,
        pairing_open_at: session.pairing_open_at,
        study_start_at: session.study_start_at,
      },
      enrollment: enrollmentRes.data,
      match: matchRes.data || null,
    };
  }

  async getAllSessions() {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const { data, error } = await supabaseAdmin
      .from('experiment_sessions')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data;
  }

  async getOpenSessionsWithRemaining() {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const nowIso = new Date().toISOString();
    const { data: sessions, error } = await supabaseAdmin
      .from('experiment_sessions')
      .select('*')
      .or(`signup_open_at.is.null,signup_open_at.lte.${nowIso}`)
      .gt('chat_start_at', nowIso)
      .order('chat_start_at', { ascending: true });
    if (error) throw error;

    const withRemaining: any[] = [];
    for (const s of sessions || []) {
      let remaining: number | null = null;
      if (s.capacity && s.capacity > 0) {
        const { count } = await supabaseAdmin
          .from('session_enrollments')
          .select('*', { count: 'exact', head: true })
          .eq('session_id', s.id)
          .eq('status', 'confirmed');
        const confirmed = count ?? 0;
        remaining = Math.max(0, s.capacity - confirmed);
      }
      withRemaining.push({ ...s, remaining });
    }
    return withRemaining;
  }

  async deleteSession(sessionId: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const { error } = await supabaseAdmin
      .from('experiment_sessions')
      .delete()
      .eq('id', sessionId);
    if (error) throw error;
  }
}

export default SessionService;
