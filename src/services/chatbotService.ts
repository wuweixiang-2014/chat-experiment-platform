import { supabaseAdmin, supabaseClient } from '../config/supabase';

export type ChatbotResponse = {
  message: string;
  delay: number;
};

// Admin-facing avatar settings service (as default export)
const ChatbotService = {
  async setSettings(settings: {
    id?: string;
    name: string;
    description?: string;
    tone?: string;
    reply_latency_ms_min?: number;
    reply_latency_ms_max?: number;
    model_config?: Record<string, any>;
    active?: boolean;
  }) {
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
    const upsert = {
      id: settings.id,
      name: settings.name,
      description: settings.description ?? null,
      tone: settings.tone ?? null,
      reply_latency_ms_min: settings.reply_latency_ms_min ?? 200,
      reply_latency_ms_max: settings.reply_latency_ms_max ?? 1200,
      model_config: settings.model_config ?? {},
      active: settings.active ?? true,
    };
    const { data, error } = await supabaseAdmin.from('chatbot_avatars').upsert(upsert).select('*').single();
    if (error) throw error;
    return data;
  },
};

// Chat interaction helper compatible with ChatController
export class ChatService {
  async initializeChat(userId: string, sessionId: string) {
    // No-op initializer; return a reference id (sessionId)
    return { sessionId, userId };
  }

  async processMessage(sessionId: string, message: string, userId?: string) {
    // Use admin client on server to avoid RLS issues in simulation
    if (!supabaseAdmin) throw new Error('Supabase admin client not configured');

    // Persist user message
    const { data: matchData, error: matchErr } = await supabaseAdmin
      .from('matches')
      .select('id, is_bot_match, bot_id, participant_a, participant_b')
      .eq('session_id', sessionId)
      .or(`participant_a.eq.${userId},participant_b.eq.${userId}`)
      .limit(1)
      .single();
    if (matchErr || !matchData) throw (matchErr || new Error('Match not found'));

    const senderUserId = userId!;
    const { error: insErr } = await supabaseAdmin.from('chat_messages').insert({
      session_id: sessionId,
      match_id: matchData.id,
      sender_type: 'user',
      sender_user_id: senderUserId,
      content: message,
    });
    if (insErr) throw insErr;

    // Bot behavior (OpenAI optional). Falls back to echo if no key.
    let delay = 500;
    if (matchData.is_bot_match && matchData.bot_id) {
      const { data: bot } = await supabaseAdmin
        .from('chatbot_avatars')
        .select('reply_latency_ms_min, reply_latency_ms_max, name, tone, description, model_config')
        .eq('id', matchData.bot_id)
        .single();
      if (bot) {
        const min = (bot as any).reply_latency_ms_min ?? 200;
        const max = (bot as any).reply_latency_ms_max ?? 1200;
        delay = Math.floor(Math.random() * (max - min + 1)) + min;
      }
      let reply = `Echo: ${message}`;
      try {
        const apiKey = process.env.OPENAI_API_KEY;
        if (apiKey) {
          // Load recent history to give ChatGPT conversation context
          const { data: history } = await supabaseAdmin
            .from('chat_messages')
            .select('sender_type, content')
            .eq('match_id', matchData.id)
            .order('created_at', { ascending: true })
            .limit(20);

          const sysParts: string[] = [];
          if ((bot as any)?.name) sysParts.push(`You are ${bot?.name}.`);
          if ((bot as any)?.tone) sysParts.push(`Your tone is ${bot?.tone}.`);
          if ((bot as any)?.description) sysParts.push(String((bot as any).description));
          sysParts.push('You are participating in a chat-based experiment. Be concise, helpful, and collaborative.');

          const messages: Array<{ role: 'system'|'user'|'assistant', content: string }> = [
            { role: 'system', content: sysParts.join(' ') }
          ];
          for (const m of (history || [])) {
            if (!m?.content) continue;
            const role = m.sender_type === 'bot' ? 'assistant' : 'user';
            messages.push({ role, content: m.content as string });
          }
          messages.push({ role: 'user', content: message });

          const modelCfg = ((bot as any)?.model_config || {}) as Record<string, any>;
          const model = String(process.env.OPENAI_MODEL || modelCfg.model || 'gpt-4o-mini');
          const temperature = Number.isFinite(Number(modelCfg.temperature)) ? Number(modelCfg.temperature) : 0.7;

          const resp = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${apiKey}`,
            },
            body: JSON.stringify({ model, messages, temperature }),
          });
          const json = await resp.json();
          const content = json?.choices?.[0]?.message?.content;
          if (content) reply = content;
        }
      } catch {}
      const { error: botErr } = await supabaseAdmin.from('chat_messages').insert({
        session_id: sessionId,
        match_id: matchData.id,
        sender_type: 'bot',
        bot_id: matchData.bot_id,
        content: reply,
      });
      if (botErr) throw botErr;
      return { message: 'ok', delay, reply };
    }

    return { message: 'ok', delay: 0 };
  }

  async terminateChat(_sessionId: string) {
    return { ended: true };
  }

  // Auth wiring is handled at controller; no server-side session kept here.
}

export default ChatbotService;
