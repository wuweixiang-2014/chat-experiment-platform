import { supabaseAdmin } from '../config/supabase';
import EnrollmentService from './enrollmentService';
import SessionService from './sessionService';

function ts() { return Date.now(); }

export class SimulationService {
  private sessionService: SessionService;
  private enrollmentService: EnrollmentService;

  constructor() {
    this.sessionService = new SessionService();
    this.enrollmentService = new EnrollmentService();
  }

  async ensureBotAvatar() {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const { data: bots } = await supabaseAdmin.from('chatbot_avatars').select('id').eq('active', true).limit(1);
    if (bots && bots.length > 0) return bots[0];
    const { data, error } = await supabaseAdmin
      .from('chatbot_avatars')
      .insert({ name: 'TestBot', description: 'Simulation bot', tone: 'friendly', reply_latency_ms_min: 200, reply_latency_ms_max: 800, active: true })
      .select('id')
      .single();
    if (error) throw error;
    return data;
  }

  async createTestSession(title?: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const now = new Date();
    const payload = {
      title: title || `Sim Session ${ts()}`,
      description: 'Simulation session for manual testing',
      capacity: 0,
      signup_open_at: new Date(now.getTime() - 60_000).toISOString(),
      match_start_at: now.toISOString(),
      chat_start_at: now.toISOString(),
      chat_end_at: new Date(now.getTime() + 60 * 60_000).toISOString(),
    };
    const { data, error } = await supabaseAdmin.from('experiment_sessions').insert(payload).select('id').single();
    if (error) throw error;
    return data.id as string;
  }

  async createTestUser(prefix: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const email = `${prefix}-${ts()}@example.com`;
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: `Temp#${ts()}`,
      email_confirm: true,
      user_metadata: { display_name: prefix },
    });
    if (error) throw error;
    if (!data.user) throw new Error('Failed to create test user');
    return { id: data.user.id, email };
  }

  async simulateAIChat() {
    const sessionId = await this.createTestSession('Sim AI Chat');
    const user = await this.createTestUser('user');
    const bot = await this.ensureBotAvatar();
    const { error } = await (supabaseAdmin as any).from('matches').insert({
      session_id: sessionId,
      participant_a: user.id,
      participant_b: null,
      is_bot_match: true,
      bot_id: bot.id,
    });
    if (error) throw error;
    const chatUrl = `/chat.html?sessionId=${encodeURIComponent(sessionId)}&userId=${encodeURIComponent(user.id)}`;
    return { sessionId, userId: user.id, chatUrl };
  }

  async simulateUserChat() {
    const sessionId = await this.createTestSession('Sim User Chat');
    const userA = await this.createTestUser('userA');
    const userB = await this.createTestUser('userB');
    const { error } = await (supabaseAdmin as any).from('matches').insert({
      session_id: sessionId,
      participant_a: userA.id,
      participant_b: userB.id,
      is_bot_match: false,
      bot_id: null,
    });
    if (error) throw error;
    const chatUrlA = `/chat.html?sessionId=${encodeURIComponent(sessionId)}&userId=${encodeURIComponent(userA.id)}`;
    const chatUrlB = `/chat.html?sessionId=${encodeURIComponent(sessionId)}&userId=${encodeURIComponent(userB.id)}`;
    return { sessionId, users: [userA.id, userB.id], chatUrlA, chatUrlB };
  }

  async createTestStudyWithParticipants(options: {
    title: string;
    participantCount: number;
    aiPercentage?: number;
    rewardCents?: number;
  }) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');

    // 1. Create a test study session
    const study = await this.sessionService.createSession({
      title: options.title || `Test Study ${ts()}`,
      description: 'This is an automatically generated test study.',
      capacity: options.participantCount,
      reward_cents: options.rewardCents || 100,
      ai_participation_percent: options.aiPercentage || 0,
      ai_reply_latency_seconds: 1,
      is_testing: true,
      requires_prolific: true, // Simulate a prolific study
    });

    // 2. Create and enroll dummy participants
    const participants = [];
    for (let i = 0; i < options.participantCount; i++) {
      const prolificPid = `TEST-PID-${ts()}-${i}`;
      const enrollmentResult = await this.enrollmentService.enrollViaProlific(study.id, {
        prolific_pid: prolificPid,
        prolific_submission_id: `TEST-SUB-${ts()}-${i}`,
        prolific_study_id: study.prolific_study_id || study.prolific_draft_id,
        display_name: `Test User ${i + 1}`,
      });
      // Mark enrollment as confirmed and arrived for immediate matching
      await supabaseAdmin.from('session_enrollments').update({ status: 'confirmed', arrived_at: new Date().toISOString() }).eq('id', enrollmentResult.enrollment.id);
      participants.push({ prolific_pid: prolificPid, user_id: enrollmentResult.enrollment.user_id });
    }

    return { study, participants };
  }
}

export default SimulationService;
