// Slack: post the room's verdict to a channel, with an "I'm in" button for each
// owner who has not signed off. A tap in Slack signs that owner in, the shared
// room turns their card green, and the Slack message updates in place.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { OWNERS, type VerdictResult } from '../src/engine';

const VERDICT_WORD = { GO: 'GO', HOLD: 'HOLD', CANT_TELL: "CAN'T TELL" } as const;
const EMOJI = { GO: ':large_green_circle:', HOLD: ':red_circle:', CANT_TELL: ':white_circle:' } as const;

export interface RoomSummary {
  release: string;
  verdict: VerdictResult;
  signoffs: Record<string, boolean>;
  appUrl?: string;
}

export function verdictMessage(room: RoomSummary) {
  const v = room.verdict.verdict;
  const waiting = OWNERS.filter((o) => !room.signoffs[o.id]);
  const blocks: unknown[] = [
    { type: 'section', text: { type: 'mrkdwn', text: `${EMOJI[v]} *${room.release}: ${VERDICT_WORD[v]}*` } },
    { type: 'section', text: { type: 'mrkdwn', text: room.verdict.reasons.slice(0, 5).map((r) => `• ${r}`).join('\n') || '• Every stop-the-line check is green.' } },
    { type: 'context', elements: [{ type: 'mrkdwn', text: `Owners in: ${OWNERS.filter((o) => room.signoffs[o.id]).map((o) => o.name).join(', ') || 'nobody yet'}. Fixed rules decide; AI only explains.` }] },
  ];
  if (waiting.length) {
    blocks.push({
      type: 'actions',
      elements: waiting.map((o) => ({
        type: 'button', action_id: `im_in:${o.id}`, value: o.id, style: 'primary',
        text: { type: 'plain_text', text: `I'm in (${o.name}, ${o.area})` },
      })),
    });
  }
  if (room.appUrl) {
    blocks.push({ type: 'actions', elements: [{ type: 'button', action_id: 'open_room', url: room.appUrl, text: { type: 'plain_text', text: 'Open the room' } }] });
  }
  return { text: `${room.release}: ${VERDICT_WORD[v]}`, blocks };
}

/** Slack request signing: v0=HMAC-SHA256(secret, "v0:<ts>:<raw body>"), rejecting requests older than 5 minutes. */
export function verifySlack(secret: string, timestamp: string | undefined, rawBody: string, signature: string | undefined, nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!timestamp || !signature) return false;
  if (Math.abs(nowSec - Number(timestamp)) > 300) return false;
  const expected = 'v0=' + createHmac('sha256', secret).update(`v0:${timestamp}:${rawBody}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Pulls the owner id out of an interactive "I'm in" button payload. */
export function ownerFromAction(rawBody: string): { ownerId: string; responseUrl?: string; user?: string } | null {
  const payload = new URLSearchParams(rawBody).get('payload');
  if (!payload) return null;
  const p = JSON.parse(payload) as { actions?: { action_id: string; value?: string }[]; response_url?: string; user?: { username?: string; name?: string } };
  const act = p.actions?.find((a) => a.action_id.startsWith('im_in:'));
  if (!act?.value || !OWNERS.some((o) => o.id === act.value)) return null;
  return { ownerId: act.value, responseUrl: p.response_url, user: p.user?.username ?? p.user?.name };
}

export function pageMessage(opts: { drillId: string; onCall: string; errors: number; runbookUrl?: string; label?: string }) {
  const label = opts.label ?? opts.drillId;
  return {
    text: `DRILL (${label}): refunds are failing on the practice copy. Paging ${opts.onCall}.`,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: `*${label}*\n:rotating_light: *DRILL, not a real incident.* Refunds are failing on the practice copy of checkout 4.2 (${opts.errors} failed refunds).\nPaging *${opts.onCall}*, on call.` } },
      { type: 'actions', elements: [
        { type: 'button', action_id: `page_ack:${opts.drillId}`, value: opts.drillId, style: 'danger', text: { type: 'plain_text', text: "I'm on it" } },
        ...(opts.runbookUrl ? [{ type: 'button', action_id: 'open_runbook', url: opts.runbookUrl, text: { type: 'plain_text', text: 'Open runbook' } }] : []),
      ] },
    ],
  };
}

export function pageAckFromAction(rawBody: string): { drillId: string; user?: string; responseUrl?: string } | null {
  const payload = new URLSearchParams(rawBody).get('payload');
  if (!payload) return null;
  const p = JSON.parse(payload) as { actions?: { action_id: string; value?: string }[]; response_url?: string; user?: { username?: string; name?: string } };
  const act = p.actions?.find((a) => a.action_id.startsWith('page_ack:'));
  if (!act?.value) return null;
  return { drillId: act.value, user: p.user?.username ?? p.user?.name, responseUrl: p.response_url };
}
