import { describe, expect, it } from 'vitest';
import { initialSignals, type Signal } from '../src/engine';
import { makeApp } from './app';
import { memoryStore } from './store';

const githubOk = async (): Promise<Signal[]> => initialSignals()
  .filter((s) => ['e2e', 'late-changes', 'owners-named', 'runbook', 'security', 'size', 'one-way'].includes(s.id))
  .map((s) => (s.id === 'e2e' ? { ...s, colour: 'green', detail: 'Passed on this exact commit.' } : s));

const setup = (over: Partial<Parameters<typeof makeApp>[0]> = {}) => {
  let calls = 0;
  const store = memoryStore();
  const app = makeApp({ store, collect: async () => { calls++; return githubOk(); }, generate: null, ...over });
  return { app, store, calls: () => calls };
};
const json = async (r: Response) => r.json() as Promise<any>;

describe('/api', () => {
  it('room merges live GitHub signals with the seeded ones and decides with the rules', async () => {
    const { app } = setup();
    const room = await json(await app.request('/api/room'));
    expect(room.signals).toHaveLength(18);
    expect(room.signals.find((s: Signal) => s.id === 'e2e').colour).toBe('green');
    expect(room.verdict.verdict).toBe('HOLD'); // Sam has not said "I'm in"
  });

  it('caches GitHub reads so many visitors cost one read', async () => {
    const { app, calls } = setup();
    await app.request('/api/room'); await app.request('/api/room'); await app.request('/api/room');
    expect(calls()).toBe(1);
  });

  it('a GitHub failure turns its signals grey instead of guessing', async () => {
    const { app } = setup({ collect: async () => { throw new Error('rate limited'); } });
    const room = await json(await app.request('/api/room'));
    expect(room.signals.find((s: Signal) => s.id === 'e2e').colour).toBe('grey');
    expect(room.verdict.verdict).toBe('HOLD');
  });

  it('a sign-off is shared: the next read sees it', async () => {
    const { app } = setup();
    const post = await app.request('/api/signoff', { method: 'POST', body: JSON.stringify({ ownerId: 'payments', status: 'IN' }), headers: { 'content-type': 'application/json' } });
    expect((await json(post)).signoffs.payments).toBe(true);
    const room = await json(await app.request('/api/room'));
    expect(room.signals.find((s: Signal) => s.id === 'owners-in').colour).toBe('green');
    await app.request('/api/reset-demo', { method: 'POST' });
    expect((await json(await app.request('/api/room'))).signoffs.payments).toBe(false);
  });

  it('rejects unknown owners', async () => {
    const { app } = setup();
    const r = await app.request('/api/signoff', { method: 'POST', body: JSON.stringify({ ownerId: 'eve', status: 'IN' }) });
    expect(r.status).toBe(400);
  });

  it('briefing: AI text is checked, cached, and capped per day', async () => {
    let n = 0;
    const generate = async () => { n++; return 'Tests are not current [late-changes]. The moon is full.'; };
    const { app } = setup({ generate, maxAiCallsPerDay: 1 });
    const b1 = await json(await app.request('/api/briefing', { method: 'POST' }));
    expect(b1).toMatchObject({ source: 'ai', text: 'Tests are not current [late-changes].', dropped: 1 });
    const b2 = await json(await app.request('/api/briefing', { method: 'POST' }));
    expect(b2.source).toBe('cache');
    await app.request('/api/signoff', { method: 'POST', body: JSON.stringify({ ownerId: 'payments', status: 'IN' }) });
    const b3 = await json(await app.request('/api/briefing', { method: 'POST' }));
    expect(b3).toMatchObject({ source: 'rules', capped: true });
    expect(n).toBe(1);
  });

  it('briefing falls back to rules when Bedrock fails or is switched off', async () => {
    const failing = setup({ generate: async () => { throw new Error('AccessDenied'); } });
    expect((await json(await failing.app.request('/api/briefing', { method: 'POST' }))).source).toBe('rules');
    const off = setup({ generate: async () => 'x [e2e].', aiEnabled: false });
    expect((await json(await off.app.request('/api/briefing', { method: 'POST' }))).source).toBe('rules');
  });
});

describe('verdict-change alerts', () => {
  it('publishes to SNS when the verdict changes, not on the first reading', async () => {
    const sent: string[] = [];
    let fail = false;
    const { app } = setup({
      refreshSeconds: 0,
      collect: async () => (await githubOk()).map((s) => (s.id === 'e2e' ? { ...s, colour: fail ? 'red' as const : 'grey' as const, detail: fail ? 'Failed.' : 'Still running.' } : s)),
      aws: { region: 'us-east-2', alertsTopicArn: 'arn:aws:sns:us-east-2:1:fire-drill-alerts', async publishAlert(subject) { sent.push(subject); } },
    });
    await app.request('/api/signoff', { method: 'POST', body: JSON.stringify({ ownerId: 'payments', status: 'IN' }), headers: { 'content-type': 'application/json' } });
    const first = await json(await app.request('/api/room'));
    expect(sent).toHaveLength(0);
    expect(first.aws.services).toContain('SNS verdict alerts');
    fail = true;
    const second = await json(await app.request('/api/room'));
    expect(second.verdict.verdict).not.toBe(first.verdict.verdict);
    expect(sent[0]).toMatch(new RegExp(`now ${second.verdict.verdict} \\(was ${first.verdict.verdict}\\)`));
    await app.request('/api/room');
    expect(sent).toHaveLength(1);
  });
});

describe('judge sign-in (Cognito)', () => {
  const auth = { region: 'us-east-2', userPoolId: 'us-east-2_x', clientId: 'c', verify: async (t: string) => (t === 'good' ? 'judge' : null) };
  it('reading is open; changing state needs a valid token', async () => {
    const { app } = setup({ auth });
    expect((await app.request('/api/room')).status).toBe(200);
    expect(await json(await app.request('/api/auth-config'))).toEqual({ required: true, region: 'us-east-2', clientId: 'c' });
    const post = (token?: string) => app.request('/api/reset-demo', { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {} });
    expect((await post()).status).toBe(401);
    expect((await post('bad')).status).toBe(401);
    expect((await post('good')).status).toBe(200);
  });
  it('is off without Cognito settings', async () => {
    const { app } = setup();
    expect(await json(await app.request('/api/auth-config'))).toEqual({ required: false });
    expect((await app.request('/api/reset-demo', { method: 'POST' })).status).toBe(200);
  });
});
