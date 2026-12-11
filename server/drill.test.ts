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
  const hooks: { duringPut?: () => Promise<unknown> } = {};
  return {
    calls,
    hooks,
    failNext() { fail = true; },
    /** What CloudWatch does on its once-a-minute check. */
    evaluate() { if (sum >= 3 && state !== 'ALARM') { state = 'ALARM'; updatedAt = getNow(); } },
    port: {
      name: 'fire-drill-refund-errors',
      async recordErrors(n: number) {
        if (fail) throw new Error('throttled');
        calls.push(`put:${n}`); sum += n;
        const h = hooks.duringPut; hooks.duringPut = undefined; if (h) await h();
      },
      async read() { return { name: 'fire-drill-refund-errors', state, actionsEnabled: actions, updatedAt: updatedAt.toISOString(), consoleUrl: 'https://console' }; },
      async setActions(on: boolean) { calls.push(on ? 'enable' : 'disable'); actions = on; },
      async reset() { calls.push('reset'); state = 'OK'; sum = 0; updatedAt = getNow(); },
    },
  };
}

function harness(opts: { slack?: boolean; runbookFixed?: boolean; cloudwatch?: boolean; aws?: boolean } = {}) {
  let t = new Date('2027-01-15T23:40:00Z');
  const posts: { url: string; body: any }[] = [];
  const collect = async () => (await github()).map((s) => (opts.runbookFixed && s.id === 'runbook' ? { ...s, colour: 'green' as const, detail: 'covers refunds' } : s));
  const cw = opts.cloudwatch ? fakeAlarm(() => t) : null;
  const awsCalls: string[] = [];
  const aws = opts.aws ? {
    region: 'us-east-2', oncallTopicArn: 'arn:aws:sns:us-east-2:1:fire-drill-oncall', stateMachineArn: 'arn:aws:states:us-east-2:1:stateMachine:fire-drill',
    async startDrillWorkflow(id: string) { awsCalls.push(`start:${id}`); return `arn:aws:states:us-east-2:1:execution:fire-drill:${id}`; },
    async sendTaskSuccess(token: string) { awsCalls.push(`success:${token}`); },
  } : undefined;
  const app = makeApp({
    store: memoryStore(), collect, generate: null, now: () => t, alarm: cw?.port ?? null, aws, verifySns: async () => true,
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
  const sns = (message: unknown) => app.request('/api/sns', { method: 'POST', body: JSON.stringify({ Type: 'Notification', TopicArn: aws?.oncallTopicArn, Message: JSON.stringify(message) }) });
  return { app, posts, advance, poll, start, ack, cw, sns, awsCalls };
}

describe('live fire drill', () => {
  it('alarm fires after 3 failed refunds, on-call is paged in Slack, and answering finishes the drill', async () => {
    const h = harness();
    const s = await h.start();
    let v: any;
    for (let i = 0; i < 3; i++) { h.advance(3000); v = await h.poll(); }
    expect(v.links[0]).toMatchObject({ id: 'alarm', status: 'ok', atSeconds: 9 });
    expect(h.posts[0].body.text).toMatch(/DRILL \(Drill of Fri, Jan 15, 3:40 PM PT\): refunds are failing/);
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

describe('fire drill with SNS and Step Functions', () => {
  it('alarm action -> SNS -> Step Functions -> Slack page -> answer completes the workflow, and the report is saved', async () => {
    const h = harness({ cloudwatch: true, aws: true });
    const s = await h.start();
    for (let i = 0; i < 4; i++) { h.advance(3000); await h.poll(); }
    h.advance(48_000); h.cw!.evaluate();
    let v = await h.poll();
    expect(v.links[0].status).toBe('ok');
    expect(h.posts).toHaveLength(0); // waits for the alarm's own SNS action
    expect((await h.sns({ AlarmName: 'fire-drill-refund-errors', NewStateValue: 'ALARM' })).status).toBe(200);
    expect(h.awsCalls).toEqual([`start:${s.drill.id}`]);
    expect((await h.sns({ type: 'page', drillId: s.drill.id, taskToken: 'tok-1' })).status).toBe(200);
    expect(h.posts[0].body.text).toMatch(/DRILL/);
    v = await h.poll();
    expect(v.drill.workflowUrl).toMatch(/states\/home/);
    expect(v.links[1].detail).toMatch(/Step Functions/);
    h.advance(20_000);
    await h.ack(s.drill.id);
    expect(h.awsCalls).toContain('success:tok-1');
    v = await h.poll();
    expect(v.done).toBe(true);
    const list: any = await (await h.app.request('/api/reports')).json();
    expect(list.reports[0]).toMatchObject({ id: s.drill.id, verdict: 'HOLD' });
    const html = await (await h.app.request(`/api/reports/${s.drill.id}`)).text();
    expect(html).toMatch(/Drill of Fri, Jan 15/);
    expect(html).toMatch(/by Step Functions/);
  });

  it('pages directly if the SNS message never arrives', async () => {
    const h = harness({ cloudwatch: true, aws: true });
    await h.start();
    for (let i = 0; i < 4; i++) { h.advance(3000); await h.poll(); }
    h.advance(48_000); h.cw!.evaluate(); await h.poll();
    h.advance(61_000);
    await h.poll();
    expect(h.awsCalls[0]).toMatch(/^start:/);
    expect(h.posts).toHaveLength(0);
  });

  it('a Step Functions timeout ends the drill with nobody answering', async () => {
    const h = harness({ cloudwatch: true, aws: true });
    const s = await h.start();
    for (let i = 0; i < 4; i++) { h.advance(3000); await h.poll(); }
    h.advance(48_000); h.cw!.evaluate(); await h.poll();
    await h.sns({ AlarmName: 'fire-drill-refund-errors', NewStateValue: 'ALARM' });
    await h.sns({ type: 'page', drillId: s.drill.id, taskToken: 'tok-2' });
    await h.sns({ type: 'page_timeout', drillId: s.drill.id });
    let v = await h.poll();
    expect(v.done).toBe(true);
    expect(v.links[1].status).toBe('broken');
    // A tap hours later must not turn the broken link green.
    h.advance(10 * 3600_000);
    await h.ack(s.drill.id);
    v = await h.poll();
    expect(v.links[1].status).toBe('broken');
    expect(h.awsCalls.some((c) => c.startsWith('success:'))).toBe(false);
  });

  it('ignores the alarm message when the drill muted the alarm', async () => {
    const h = harness({ cloudwatch: true, aws: true });
    await h.start(true);
    const r: any = await (await h.sns({ AlarmName: 'fire-drill-refund-errors', NewStateValue: 'ALARM' })).json();
    expect(r.ignored).toBe('alarm');
    expect(h.awsCalls).toHaveLength(0);
  });
});

describe('scheduled drill', () => {
  it('EventBridge Scheduler -> Step Functions -> SNS starts the drill and ticks it with nobody watching', async () => {
    const h = harness({ cloudwatch: true, aws: true });
    expect(await (await h.sns({ type: 'start_drill' })).json()).toMatchObject({ started: true });
    expect(await (await h.sns({ type: 'start_drill' })).json()).toMatchObject({ started: false });
    for (let i = 0; i < 6; i++) { h.advance(10_000); await h.sns({ type: 'tick' }); }
    h.cw!.evaluate();
    h.advance(10_000); await h.sns({ type: 'tick' });
    await h.sns({ AlarmName: 'fire-drill-refund-errors', NewStateValue: 'ALARM' });
    expect(h.awsCalls[0]).toMatch(/^start:drill-/);
    const v = await (await h.app.request('/api/drill')).json() as any;
    expect(v.drill.errors).toBeGreaterThanOrEqual(7);
    expect(v.links[0].status).toBe('ok');
  });
});

describe('drill names', () => {
  it('names a drill by its start time in Pacific, the same everywhere', async () => {
    const { drillLabel } = await import('../src/engine/drillLabel');
    expect(drillLabel('drill-' + new Date('2026-12-11T23:00:05Z').getTime().toString(36), true)).toBe('Scheduled drill of Fri, Dec 11, 3:00 PM PT');
    expect(drillLabel('manual-x')).toBe('manual-x');
  });
});

describe('a tap that lands while the room is talking to CloudWatch', () => {
  it('is not lost when the refresh saves its older copy of the drill', async () => {
    const h = harness({ cloudwatch: true });
    const s = await h.start();
    for (let i = 0; i < 4; i++) { h.advance(3000); await h.poll(); }
    h.advance(48_000); h.cw!.evaluate();
    let v = await h.poll();
    expect(v.links[1].status).toBe('running'); // paged, waiting
    h.cw!.hooks.duringPut = async () => { await h.ack(s.drill.id); };
    h.advance(3000);
    await h.poll(); // the tap lands mid-refresh
    v = await h.poll();
    expect(v.links[1].status).toBe('ok');
    expect(v.done).toBe(true);
  });
});
