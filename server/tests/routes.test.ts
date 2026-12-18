import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

describe('Express API Security & Validation', () => {
  const app = createApp();

  it('rejects host moderation without JWT authorization', async () => {
    const res = await request(app)
      .patch('/api/sessions/VVIT-402/questions/00000000-0000-0000-0000-000000000000/moderate')
      .send({ status: 'approved' });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
  });

  it('rejects poll creation without host JWT', async () => {
    const res = await request(app)
      .post('/api/sessions/VVIT-402/polls')
      .send({ type: 'mcq', question: 'Ready?', options: ['Yes', 'No'] });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
  });

  it('rejects settings updates without host JWT', async () => {
    const res = await request(app)
      .patch('/api/sessions/VVIT-402/settings')
      .send({ locked: true });

    expect(res.status).toBe(401);
  });

  it('returns 404 JSON for unknown routes', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('NOT_FOUND');
  });
});
