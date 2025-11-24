import { supabaseAdmin } from '../config/supabase';
import ProlificService from './prolificService';

type ProlificEnrollOptions = {
  prolific_pid: string;
  prolific_submission_id?: string;
  prolific_study_id?: string;
  display_name?: string;
};

const sanitizeLocalPart = (pid: string): string => {
  const base = pid.toLowerCase().replace(/[^a-z0-9._-]/g, '-');
  const trimmed = base.replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
  return (trimmed || `participant-${Date.now()}`).slice(0, 60);
};

const trimString = (value?: string | null): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : undefined;
};

export class EnrollmentService {
  private prolificService: ProlificService;

  constructor() {
    this.prolificService = new ProlificService();
  }

  async enroll(sessionId: string, email: string, displayName?: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const disabled = String(process.env.DISABLE_LOCAL_ENROLLMENT || '').toLowerCase() === 'true';
    if (disabled) {
      const err = new Error('Local enrollment is disabled. Please enroll via Prolific.');
      (err as any).status = 403;
      throw err;
    }

    const { data: session, error: sErr } = await supabaseAdmin
      .from('experiment_sessions')
      .select('id, capacity, chat_start_at, signup_open_at, requires_prolific, prolific_study_id')
      .eq('id', sessionId)
      .single();
    if (sErr || !session) throw new Error('Session not found');

    if (session.requires_prolific) {
      const err = new Error('This session only accepts participants via Prolific');
      (err as any).status = 403;
      throw err;
    }

    await this.assertCapacityAvailable(sessionId, session.capacity);

    let userId: string | null = null;
    const { data: usersPage } = await supabaseAdmin.auth.admin.listUsers();
    const found = usersPage?.users?.find(u => (u.email || '').toLowerCase() === email.toLowerCase());
    if (found) {
      userId = found.id;
    } else {
      const { data: inviteData, error: inviteErr } = await supabaseAdmin.auth.admin.inviteUserByEmail(email, {
        data: { display_name: displayName },
      });
      if (inviteErr) throw inviteErr;
      userId = inviteData?.user?.id ?? null;
      if (!userId) throw new Error('Failed to invite user');
    }

    return this.upsertEnrollment({
      sessionId,
      userId: userId!,
      insert: {
        status: 'pending_verification',
      },
    });
  }

  async enrollViaProlific(sessionId: string, options: ProlificEnrollOptions) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');

    const prolificPid = options.prolific_pid.trim();
    if (!prolificPid) {
      const err = new Error('prolific_pid is required');
      (err as any).status = 400;
      throw err;
    }

    const submissionId = trimString(options.prolific_submission_id);
    if (submissionId && !/^[A-Za-z0-9_-]{1,160}$/.test(submissionId)) {
      const err = new Error('prolific_submission_id must be alphanumeric/underscore/dash (max 160 chars)');
      (err as any).status = 400;
      throw err;
    }

    const normaliseStudyId = (value?: string | null) => {
      if (!value) return undefined;
      try {
        return this.prolificService.ensureValidStudyId(value);
      } catch (err: any) {
        const e = new Error(err?.message || String(err));
        (e as any).status = 400;
        throw e;
      }
    };

    const { data: session, error: sErr } = await supabaseAdmin
      .from('experiment_sessions')
      .select('id, capacity, requires_prolific, prolific_study_id')
      .eq('id', sessionId)
      .single();
    if (sErr || !session) throw new Error('Session not found');

    const requestedStudyId = normaliseStudyId(trimString(options.prolific_study_id));
    const sessionStudyId = normaliseStudyId(session.prolific_study_id);
    let studyId = requestedStudyId ?? sessionStudyId;

    if (session.requires_prolific && !studyId) {
      const err = new Error('Session is configured for Prolific but no study is linked yet');
      (err as any).status = 409;
      throw err;
    }
    if (requestedStudyId && sessionStudyId && requestedStudyId !== sessionStudyId) {
      const err = new Error('Provided Prolific study does not match the linked session study');
      (err as any).status = 400;
      throw err;
    }

    if (submissionId && this.prolificService.isEnabled()) {
      try {
        const submission = await this.prolificService.getSubmission(submissionId);
        if (submission.participant_id && submission.participant_id !== prolificPid) {
          const err = new Error('Submission does not belong to the provided Prolific participant');
          (err as any).status = 400;
          throw err;
        }
        if (submission.study) {
          const submissionStudy = normaliseStudyId(submission.study);
          if (!studyId) {
            studyId = submissionStudy;
          } else if (submissionStudy && studyId !== submissionStudy) {
            const err = new Error('Submission study does not match the session Prolific study');
            (err as any).status = 400;
            throw err;
          }
        }
      } catch (validationErr: any) {
        const message = validationErr instanceof Error ? validationErr.message : String(validationErr);
        const err = new Error(`Failed to verify Prolific submission: ${message}`);
        (err as any).status = 400;
        throw err;
      }
    }

    let userId: string | undefined;
    const { data: profile, error: profileErr } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('prolific_pid', prolificPid)
      .maybeSingle();
    if (profileErr) throw profileErr;
    if (profile?.id) {
      userId = profile.id;
    }

    if (!userId) {
      const { data: prior, error: priorErr } = await supabaseAdmin
        .from('session_enrollments')
        .select('user_id')
        .eq('prolific_pid', prolificPid)
        .not('user_id', 'is', null)
        .limit(1);
      if (priorErr) throw priorErr;
      if (prior && prior.length > 0) {
        userId = prior[0].user_id as string | undefined;
      }
    }

    const displayName = trimString(options.display_name);
    const fallbackName = displayName || `Prolific ${prolificPid.slice(0, 6)}`;

    if (!userId) {
      const domain = process.env.PROLIFIC_FAKE_EMAIL_DOMAIN || 'prolific.local';
      const email = `${sanitizeLocalPart(prolificPid)}@${domain}`;
      const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: {
          display_name: fallbackName,
          role: 'participant',
          prolific_pid: prolificPid,
        },
      });
      if (createErr) throw createErr;
      userId = created?.user?.id || undefined;
      if (!userId) throw new Error('Failed to create Prolific participant account');

      await supabaseAdmin.from('profiles').upsert({
        id: userId,
        email,
        display_name: fallbackName,
        prolific_pid: prolificPid,
      });
    } else if (displayName) {
      await supabaseAdmin.from('profiles').update({ display_name: displayName }).eq('id', userId);
    }

    if (!userId) throw new Error('Unable to resolve user for Prolific enrollment');

    const { data: existingEnrollment, error: existingErr } = await supabaseAdmin
      .from('session_enrollments')
      .select('*')
      .eq('session_id', sessionId)
      .eq('user_id', userId)
      .maybeSingle();
    if (existingErr) throw existingErr;

    if (existingEnrollment) {
      const updateFields: Record<string, any> = {};
      if (studyId && existingEnrollment.prolific_study_id !== studyId) updateFields.prolific_study_id = studyId;
      if (existingEnrollment.prolific_pid !== prolificPid) updateFields.prolific_pid = prolificPid;
      if (submissionId && existingEnrollment.prolific_submission_id !== submissionId) {
        updateFields.prolific_submission_id = submissionId;
        updateFields.prolific_status = 'submitted';
        updateFields.prolific_synced_at = null;
      }
      if (Object.keys(updateFields).length) {
        const { data: updated, error: updateErr } = await supabaseAdmin
          .from('session_enrollments')
          .update(updateFields)
          .eq('id', existingEnrollment.id)
          .select('*')
          .single();
        if (updateErr) throw updateErr; // Keep existing enrollment on update failure

        const { data: authData, error: authErr } = await supabaseAdmin.auth.admin.generateLink({ type: 'magiclink', email: (await supabaseAdmin.auth.admin.getUserById(userId)).data.user!.email! });
        if (authErr) throw authErr;

        return { enrollment: updated, session: authData.properties };
      }

      const { data: authData, error: authErr } = await supabaseAdmin.auth.admin.generateLink({ type: 'magiclink', email: (await supabaseAdmin.auth.admin.getUserById(userId)).data.user!.email! });
      if (authErr) throw authErr;

      return { enrollment: existingEnrollment, session: authData.properties };
    }

    await this.assertCapacityAvailable(sessionId, session.capacity);

    const insertPayload: Record<string, any> = {
      session_id: sessionId,
      user_id: userId,
      status: 'pending_verification',
      prolific_pid: prolificPid,
      prolific_study_id: studyId ?? null,
      prolific_submission_id: submissionId ?? null,
      prolific_status: submissionId ? 'submitted' : 'pending',
      prolific_synced_at: null,
    };

    const enrollment = await this.upsertEnrollment({
      sessionId,
      userId,
      insert: insertPayload,
    });

    // Generate a session (JWT) for the newly enrolled user
    const { data: authData, error: authErr } = await supabaseAdmin.auth.admin.generateLink({ type: 'magiclink', email: (await supabaseAdmin.auth.admin.getUserById(userId)).data.user!.email! });
    if (authErr) throw authErr;

    return { enrollment, session: authData.properties };
  }

  async confirmEnrollment(enrollmentId: string, options?: { notifyProlific?: boolean }) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const { data: enrollment, error } = await supabaseAdmin
      .from('session_enrollments')
      .select('id, prolific_submission_id, prolific_status')
      .eq('id', enrollmentId)
      .single();
    if (error || !enrollment) {
      const err = new Error('Enrollment not found');
      (err as any).status = 404;
      throw err;
    }

    const now = new Date().toISOString();
    const notifyProlific = options?.notifyProlific ?? true;
    const shouldSync = notifyProlific && !!enrollment.prolific_submission_id && this.prolificService.isEnabled();
    if (shouldSync) {
      await this.prolificService.approveSubmission(enrollment.prolific_submission_id as string);
    }

    const updates: Record<string, any> = {
      status: 'confirmed',
      verified_at: now,
    };
    if (shouldSync) {
      updates.prolific_status = 'approved';
      updates.prolific_synced_at = now;
    }

    const { data: updated, error: updateErr } = await supabaseAdmin
      .from('session_enrollments')
      .update(updates)
      .eq('id', enrollmentId)
      .select('*')
      .single();
    if (updateErr) throw updateErr;
    return updated;
  }

  async returnEnrollment(enrollmentId: string, feedback?: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const { data: enrollment, error } = await supabaseAdmin
      .from('session_enrollments')
      .select('id, prolific_submission_id, prolific_status')
      .eq('id', enrollmentId)
      .single();
    if (error || !enrollment) {
      const err = new Error('Enrollment not found');
      (err as any).status = 404;
      throw err;
    }

    const now = new Date().toISOString();
    const hasSubmission = !!enrollment.prolific_submission_id;
    const prolificEnabled = this.prolificService.isEnabled();
    if (hasSubmission && prolificEnabled) {
      await this.prolificService.returnSubmission(
        enrollment.prolific_submission_id as string,
        feedback || 'Participation requirements not met'
      );
    }

    const updates: Record<string, any> = {
      status: 'cancelled',
      verified_at: now,
    };
    if (hasSubmission) {
      updates.prolific_status = prolificEnabled ? 'returned' : 'pending_return';
      if (prolificEnabled) {
        updates.prolific_synced_at = now;
      }
    }

    const { data: updated, error: updateErr } = await supabaseAdmin
      .from('session_enrollments')
      .update(updates)
      .eq('id', enrollmentId)
      .select('*')
      .single();
    if (updateErr) throw updateErr;
    return updated;
  }

  private async assertCapacityAvailable(sessionId: string, capacity?: number | null) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    if (!capacity || capacity <= 0) return;
    const { count, error } = await supabaseAdmin
      .from('session_enrollments')
      .select('*', { count: 'exact', head: true })
      .eq('session_id', sessionId)
      .eq('status', 'confirmed');
    if (error) throw error;
    const confirmed = count ?? 0;
    if (confirmed >= capacity) {
      const full = new Error('Session is full');
      (full as any).status = 409;
      throw full;
    }
  }

  private async upsertEnrollment(params: {
    sessionId: string;
    userId: string;
    insert: Record<string, any>;
  }) {
    const { sessionId, userId, insert } = params;
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');

    const payload = { session_id: sessionId, user_id: userId, ...insert };
    const { data: enroll, error: eErr } = await supabaseAdmin
      .from('session_enrollments')
      .insert(payload)
      .select('*')
      .single();
    if (eErr) {
      const { data: existing, error: selErr } = await supabaseAdmin
        .from('session_enrollments')
        .select('*')
        .eq('session_id', sessionId)
        .eq('user_id', userId)
        .maybeSingle();
      if (selErr) throw eErr;
      if (!existing) throw eErr;
      return existing;
    }
    return enroll;
  }
}

export default EnrollmentService;
