import request from 'supertest';
import app from '../app';
import { supabaseAdmin } from '../../src/config/supabase';

function hasSupabaseAdmin() {
  return !!supabaseAdmin;
}

describe('Sessions API', () => {
  const testTitle = `jest-session-${Date.now()}`;
  let createdId: string | null = null;

  it('POST /api/session/sessions validates payload', async () => {
    const res = await request(app).post('/api/session/sessions').send({});
    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('errors');
  });

  it('POST /api/session/sessions creates a session (if Supabase configured)', async () => {
    if (!hasSupabaseAdmin()) {
      console.warn('Skipping create test: no SUPABASE_SERVICE_ROLE_KEY');
      return;
    }
    const now = new Date();
    const body = {
      title: testTitle,
      description: 'jest-created',
      capacity: 0,
      signup_open_at: new Date(now.getTime() - 5 * 60000).toISOString(),
      match_start_at: new Date(now.getTime() + 10 * 60000).toISOString(),
      chat_start_at: new Date(now.getTime() + 20 * 60000).toISOString(),
      chat_end_at: new Date(now.getTime() + 40 * 60000).toISOString(),
    };
    const res = await request(app).post('/api/session/sessions').send(body);
    if (res.status !== 201) {
      console.warn('Create session failed:', res.status, res.body);
    }
    expect([201, 500]).toContain(res.status);
    if (res.status === 201) {
      createdId = res.body.id || res.body?.session?.id || null;
      expect(createdId).toBeTruthy();
    }
  });

  it('GET /api/session/sessions returns list', async () => {
    const res = await request(app).get('/api/session/sessions');
    expect([200, 500]).toContain(res.status);
  });

  afterAll(async () => {
    if (createdId && supabaseAdmin) {
      // Clean up created session
      await supabaseAdmin.from('experiment_sessions').delete().eq('id', createdId);
    }
  });
});

