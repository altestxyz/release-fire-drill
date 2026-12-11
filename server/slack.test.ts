import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { makeApp } from './app';
import { memoryStore } from './store';
import { ownerFromAction, verdictMessage, verifySlack } from './slack';
import { decide, initialSignals } from '../src/engine';

const secret = 'test-signing-secret';
const sign = (ts: string, body: string) => 'v0=' + createHmac('sha256', secret).update(`v0:${ts}:${body}`).digest('hex');
const tapBody = (ownerId: string) => 'payload=' + encodeURIComponent(JSON.stringify({
  actions: [{ action_id: `im_in:${ownerId}`, value: ownerId }], response_url: 'https://hooks.slack.test/respond', user: { username: 'sam' },
}));

describe('slack', () => {
  it('message shows the verdict, reasons and an I am in button per waiting owner', () => {
    const signoffs = { checkout: true, payments: false, database: true };
    const m = verdictMessage({ release: 'Checkout 4.2', verdict: decide(initialSignals(signoffs)), signoffs }) as { text: string; blocks: { type: string; elements?: { action_id: string }[] }[] };
    expect(m.text).toBe('Checkout 4.2: HOLD');
    const buttons = m.blocks.filter((b) => b.type === 'actions').flatMap((b) => b.elements ?? []);
    expect(buttons.map((b) => b.action_id)).toEqual(['im_in:payments']);
  });

  it('verifies Slack signatures and rejects old or forged requests', () => {
    const body = 'payload=x';
    expect(verifySlack(secret, '1000', body, sign('1000', body), 1000)).toBe(true);
    expect(verifySlack(secret, '1000', body, sign('1000', 'payload=y'), 1000)).toBe(false);
    expect(verifySlack(secret, '1000', body, sign('1000', body), 2000)).toBe(false);
  });

  it('reads the owner from a button tap and ignores unknown owners', () => {
    expect(ownerFromAction(tapBody('payments'))?.ownerId).toBe('payments');
    expect(ownerFromAction(tapBody('mallory'))).toBeNull();
  });

  it('a tap in Slack signs the owner in for everyone and updates the Slack message', async () => {
    const posts: { url: string; body: any }[] = [];
    const now = new Date('2027-01-15T23:40:00Z');
    const app = makeApp({
      store: memoryStore(), collect: async () => [], generate: null, now: () => now,
      slack: { webhookUrl: 'https://hooks.slack.test/channel', signingSecret: secret, post: async (url, body) => { posts.push({ url, body }); } },
    });
    await app.request('/api/slack/post', { method: 'POST' });
    expect(posts[0].url).toBe('https://hooks.slack.test/channel');
    const ts = String(Math.floor(now.getTime() / 1000));
    const body = tapBody('payments');
    const r = await app.request('/api/slack/actions', { method: 'POST', body, headers: { 'x-slack-request-timestamp': ts, 'x-slack-signature': sign(ts, body) } });
    expect(r.status).toBe(200);
    expect(posts[1].url).toBe('https://hooks.slack.test/respond');
    expect(posts[1].body.replace_original).toBe(true);
    const room = await (await app.request('/api/room')).json() as { signoffs: Record<string, boolean> };
    expect(room.signoffs.payments).toBe(true);
  });

  it('a misconfigured webhook is refused without leaking its value, and posts are limited to one a minute', async () => {
    const errors: string[] = [];
    const orig = console.error; console.error = (m: string) => { errors.push(m); };
    const bad = makeApp({ store: memoryStore(), collect: async () => [], generate: null, slack: { webhookUrl: '0123456789abcdef0123456789abcdef' } });
    const r = await bad.request('/api/slack/post', { method: 'POST' });
    console.error = orig;
    expect(r.status).toBe(503);
    expect(errors.join(' ')).not.toContain('0123456789abcdef');
    let t = new Date('2027-01-15T23:40:00Z');
    const ok = makeApp({ store: memoryStore(), collect: async () => [], generate: null, now: () => t, slack: { webhookUrl: 'https://hooks.slack.com/services/x', post: async () => undefined } });
    expect((await ok.request('/api/slack/post', { method: 'POST' })).status).toBe(200);
    expect((await ok.request('/api/slack/post', { method: 'POST' })).status).toBe(429);
    t = new Date(t.getTime() + 61_000);
    expect((await ok.request('/api/slack/post', { method: 'POST' })).status).toBe(200);
  });

  it('rejects unsigned taps', async () => {
    const app = makeApp({ store: memoryStore(), collect: async () => [], generate: null, slack: { signingSecret: secret } });
    const r = await app.request('/api/slack/actions', { method: 'POST', body: tapBody('payments') });
    expect(r.status).toBe(401);
  });
});
