import request from 'supertest';
import app from '../app';

describe('Health API', () => {
  it('GET /api/health/db returns env flags and table checks', async () => {
    const res = await request(app).get('/api/health/db');
    expect([200, 500]).toContain(res.status);
    expect(res.body).toHaveProperty('env');
    expect(res.body.env).toHaveProperty('hasUrl');
    expect(res.body).toHaveProperty('tables');
    expect(Array.isArray(res.body.tables)).toBe(true);
  });
});

