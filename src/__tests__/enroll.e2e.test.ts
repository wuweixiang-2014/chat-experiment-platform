import request from 'supertest';
import app from '../app';

describe('Enroll API', () => {
  it('POST /api/session/sessions/:id/enroll requires email', async () => {
    const res = await request(app).post('/api/session/sessions/00000000-0000-0000-0000-000000000000/enroll').send({});
    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('message');
  });
});

