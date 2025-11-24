import { supabaseAdmin } from '../config/supabase';
import logger from '../utils/logger';

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const MatchingService = {
  // Keep signature compatible with AdminController.startMatching(session)
  async startMatching(sessionId: string) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    if (!sessionId) throw new Error('Session id required');

    const { data: sess, error: sessErr } = await supabaseAdmin
      .from('experiment_sessions')
      .select('id, allow_bot_fallback, ai_participation_percent, is_testing')
      .eq('id', sessionId)
      .single();
    if (sessErr || !sess) throw (sessErr || new Error('Session not found'));

    // 1. Find confirmed, arrived, and unmatched enrollments
    const { data: enrolls, error: enrErr } = await supabaseAdmin
      .from('session_enrollments')
      .select('user_id')
      .eq('session_id', sessionId)
      .eq('status', 'confirmed')
      .not('arrived_at', 'is', null) // User must have arrived
      .is('match_id', null); // User must not be matched yet

    if (enrErr) throw enrErr;
    if (!enrolls || enrolls.length === 0) {
      logger.info(`[MatchingService] No users to match for session ${sessionId}`);
      return; // nothing to match
    }

    const waitingUserIds = shuffle(enrolls.map(e => e.user_id));
    logger.info(`[MatchingService] Found ${waitingUserIds.length} users waiting for matching in session ${sessionId}`);

    // 2. Determine who will be matched with an AI based on percentage
    const aiMatchCount = Math.floor(waitingUserIds.length * (sess.ai_participation_percent / 100));
    const usersToMatchWithAi = waitingUserIds.splice(0, aiMatchCount);
    const usersToMatchWithHuman = waitingUserIds; // The rest of the users

    const matchesToInsert: any[] = [];

    // 3. Pair human users with each other
    for (let i = 0; i < usersToMatchWithHuman.length; i += 2) {
      const userA = usersToMatchWithHuman[i];
      const userB = usersToMatchWithHuman[i + 1];

      if (userA && userB) {
        // Create a human-human pair
        matchesToInsert.push({
          session_id: sessionId,
          participant_a: userA,
          participant_b: userB,
          is_bot_match: false,
          testing: sess.is_testing,
        });
      } else if (userA) {
        // This is the odd one out, will be matched with an AI
        usersToMatchWithAi.push(userA);
      }
    }

    // 4. Match remaining users (designated AI matches + odd-one-out) with a bot
    if (usersToMatchWithAi.length > 0) {
      let botId: string | null = null;
      if (sess.allow_bot_fallback) {
        // Select a random active bot for fallback
        const { data: bots, error: botErr } = await supabaseAdmin
          .from('chatbot_avatars')
          .select('id')
          .eq('active', true)
          .limit(20);
        if (botErr) throw botErr;
        if (bots && bots.length > 0) {
          botId = bots[Math.floor(Math.random() * bots.length)].id;
        }
      }

      if (botId) {
        usersToMatchWithAi.forEach(userId => {
          matchesToInsert.push({
            session_id: sessionId,
            participant_a: userId,
            is_bot_match: true,
            bot_id: botId,
            testing: sess.is_testing,
          });
        });
      } else {
        logger.warn(`[MatchingService] Session ${sessionId} allows bot fallback, but no active bots found. ${usersToMatchWithAi.length} users remain unmatched.`);
      }
    }

    // 5. Insert all new matches into the database and update enrollments
    if (matchesToInsert.length > 0) {
      const { data: newMatches, error: insertErr } = await supabaseAdmin
        .from('matches')
        .insert(matchesToInsert)
        .select();

      if (insertErr) throw insertErr;

      // Update enrollments with their match_id
      const enrollmentUpdates = newMatches.flatMap(match => [
        { user_id: match.participant_a, session_id: sessionId, match_id: match.id, paired_at: new Date().toISOString() },
        match.participant_b ? { user_id: match.participant_b, session_id: sessionId, match_id: match.id, paired_at: new Date().toISOString() } : null
      ]).filter(Boolean);

      const { error: updateErr } = await supabaseAdmin.from('session_enrollments').upsert(enrollmentUpdates, { onConflict: 'session_id,user_id' });
      if (updateErr) {
        // Log error but don't throw, as matches are already created.
        logger.error(`[MatchingService] Failed to update enrollments for session ${sessionId}`, updateErr);
      }

      logger.info(`[MatchingService] Created ${newMatches.length} new matches for session ${sessionId}`);
    }
  },
};

export default MatchingService;
