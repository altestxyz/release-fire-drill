import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { initialSignals, type Signal } from '../src/engine';
import { makeApp } from './app';
import { memoryStore } from './store';

const secret = 's3cret';
const github = async (): Promise<Signal[]> => initialSignals().filter((s) => ['e2e', 'late-changes', 'owners-named', 'runbook', 'security', 'size', 'one-way'].includes(s.id));

function fakeAlarm(getNow: () => Date) {
  const calls: string[] = [];
  let sum = 0; let state: 'OK' | 'ALARM' = 'OK'; let updatedAt = new Date(0); let actions = true; let fail = false;
  return {
    calls,
    failNext() { fail = true; },
    /** What CloudWatch does on its once-a-minute check. */
    evaluate() { if (sum >= 3 && state !== 'ALARM') { state = 'ALARM'; updatedAt = getNow(); } },
    port: {
      name: 'fire-drill-refund-errors',
      async recordErrors(n: number) { if (fail) throw new Error('throttled'); calls.push(`put:${n}`); sum += n; },
      async read() { return { name: 'fire-drill-refund-errors', state, actionsEnabled: actions, updatedAt: updatedAt.toISOString(), consoleUrl: 'https://console' }; },
      async setActions(on: boolean) { calls.push(on ? 'enable' : 'disable'); actions = on; },
      async reset() { calls.push('reset'); state = 'OK'; sum = 0; updatedAt = getNow(); },
    },
  };
}

function harness(opts: { slack?: boolean; runbookFixed?: boolean; cloudwatch?: boolean } = {}) {
  let t = new Date('2027-01-15T23:40:00Z');
  const posts: { url: string; body: any }[] = [];
  const collect = async () => (await github()).map((s) => (opts.runbookFixed && s.id === 'runbook' ? { ...s, colour: 'green' as const, detail: 'covers refunds' } : s));
  const cw = opts.cloudwatch ? fakeAlarm(() => t) : null;
  const app = makeApp({
    store: memoryStore(), collect, generate: null, now: () => t, alarm: cw?.port ?? null,
    slack: opts.slack === false ? {} : { webhookUrl: 'https://hooks.slack.com/services/x', signingSecret: secret, post: async (url, body) => { posts.push({ url, body }); } },
  });
  const advance = (ms: number) => { t = new Date(t.getTime() + ms); };
  const poll = async () => (await app.request('/api/drill')).json() as Promise<any>;
  const start = async (alarmMuted = false) => (await app.request('/api/drill/start', { method: 'POST', body: JSON.stringify({ alarmMuted }), headers: { 'content-type': 'application/json' } })).json() as Promise<any>;
  const ack = async (drillId: string) => {
    const body = 'payload=' + encodeURIComponent(JSON.stringify({ actions: [{ action_id: `page_ack:${drillId}`, value: drillId }], user: { username: 'priya' } }));
    const ts = String(Math.floor(t.getTime() / 1000));
    const sig = 'v0=' + createHmac('sha256', secret).update(`v0:${ts}:${body}`).digest('hex');
    return app.request('/api/slack/actions', { method: 'POST', body, headers: { 'x-slack-request-timestamp': ts, 'x-slack-signature': sig } });
  };
  return { app, posts, advance, poll, start, ack, cw };
}

describe('live fire drill', () => {
  it('alarm fires after 3 failed refunds, on-call is paged in Slack, and answering finishes the drill', async () => {
    const h = harness();
    const s = await h.start();
    let v: any;
    for (let i = 0; i < 3; i++) { h.advance(3000); v = await h.poll(); }
    expect(v.links[0]).toMatchObject({ id: 'alarm', status: 'ok', atSeconds: 9 });
    expect(h.posts[0].body.text).toMatch(/DRILL: refunds are failing/);
    expect(v.links[1].status).toBe('running');
    h.advance(42_000);
    expect((await h.ack(s.drill.id)).status).toBe(200);
    v = await h.poll();
    expect(v.done).toBe(true);
    expect(v.links[1]).toMatchObject({ status: 'ok', atSeconds: 51 });
    // The seeded runbook never mentions refunds, so the chain breaks there.
    expect(v.report.verdict).toBe('HOLD');
    expect(v.report.firstBreak).toBe('runbook');
    expect(v.links[5].status).toBe('waiting');
  });

  it('with the runbook fixed, every link holds except the AI step, which is waiting', async () => {
    const h = harness({ runbookFixed: true });
    const s = await h.start();
    for (let i = 0; i < 3; i++) { h.advance(3000); await h.poll(); }
    await h.ack(s.drill.id);
    const v = await h.poll();
    expect(v.report.verdict).toBe('GO');
    expect(v.report.firstBreak).toBeNull();
  });

  it('a muted alarm breaks the chain at step one: nobody is paged', async () => {
    const h = harness();
    await h.start(true);
    let v: any;
    for (let i = 0; i < 45; i++) { h.advance(3000); v = await h.poll(); }
    expect(h.posts).toHaveLength(0);
    expect(v.done).toBe(true);
    expect(v.report.firstBreak).toBe('alarm');
    expect(v.links[1].status).toBe('not_reached');
    expect(v.links[0].detail).toMatch(/muted/);
  });

  it('with no pager connected, the page link is broken', async () => {
    const h = harness({ slack: false });
    await h.start();
    let v: any;
    for (let i = 0; i < 4; i++) { h.advance(3000); v = await h.poll(); }
    expect(v.done).toBe(true);
    expect(v.report.firstBreak).toBe('page');
  });

  it('refuses a second drill while one is running; reset clears it', async () => {
    const h = harness();
    await h.start();
    expect((await h.app.request('/api/drill/start', { method: 'POST' })).status).toBe(409);
    await h.app.request('/api/reset-demo', { method: 'POST' });
    expect((await h.poll()).drill).toBeNull();
  });
});

describe('fire drill with a real CloudWatch alarm', () => {
  it('sends failed refunds to CloudWatch and pages only when the CloudWatch alarm goes off', async () => {
    const h = harness({ cloudwatch: true });
    await h.start();
    expect(h.cw!.calls.slice(0, 2)).toEqual(['enable', 'reset']);
    let v: any;
    for (let i = 0; i < 5; i++) { h.advance(3000); v = await h.poll(); }
    expect(v.links[0].status).toBe('running');
    expect(v.links[0].detail).toMatch(/sent to CloudWatch/);
    expect(h.posts).toHaveLength(0);
    h.advance(45_000); h.cw!.evaluate();
    v = await h.poll();
    expect(v.links[0]).toMatchObject({ status: 'ok', atSeconds: 60 });
    expect(v.links[0].detail).toMatch(/CloudWatch alarm fired/);
    expect(h.posts[0].body.text).toMatch(/DRILL/);
  });

  it('a muted CloudWatch alarm goes off but pages nobody, and its actions are switched back on afterwards', async () => {
    const h = harness({ cloudwatch: true });
    await h.start(true);
    expect(h.cw!.calls[0]).toBe('disable');
    for (let i = 0; i < 4; i++) { h.advance(3000); await h.poll(); }
    h.advance(50_000); h.cw!.evaluate(); await h.poll();
    h.advance(4 * 60_000);
    const v = await h.poll();
    expect(v.done).toBe(true);
    expect(v.links[0].status).toBe('broken');
    expect(v.links[0].detail).toMatch(/actions are muted/);
    expect(h.posts).toHaveLength(0);
    expect(h.cw!.calls.at(-1)).toBe('enable');
  });

  it('falls back to the built-in alarm rule when CloudWatch fails', async () => {
    const h = harness({ cloudwatch: true });
    await h.start();
    h.cw!.failNext();
    let v: any;
    for (let i = 0; i < 4; i++) { h.advance(3000); v = await h.poll(); }
    expect(v.links[0].status).toBe('ok');
    expect(v.links[0].detail).toMatch(/built-in alarm rule took over/);
  });
});

describe('alarm card', () => {
  it('reads the real alarm', async () => {
    const h = harness({ cloudwatch: true });
    const room: any = await (await h.app.request('/api/room')).json();
    const card = room.signals.find((s: any) => s.id === 'alarms');
    expect(card).toMatchObject({ source: 'real', colour: 'green' });
  });
});
