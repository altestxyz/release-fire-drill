// The live fire drill. Amplify Gen 3 has no background jobs, so the drill
// advances on each status poll: every poll sends one real request to the
// practice copy, the alarm rule watches its errors, and each link of the
// 2 a.m. chain is timed from the moment the fault was switched on.

import { propagate, report, type ChainLink, type Signal } from '../src/engine';

export type Fault = 'REFUNDS_ERRORS';

export interface DrillState {
  id: string;
  fault: Fault;
  startedAt: string;
  alarmMuted: boolean;
  /** 'cloudwatch' when a real CloudWatch alarm decides; 'rule' for the built-in fallback. */
  alarmSource?: 'cloudwatch' | 'rule';
  /** CloudWatch saw the alarm go off while its actions were muted. */
  mutedAlarmAt?: string;
  alarmNote?: string;
  /** How the alarm reached the app: CloudWatch -> SNS, or the app reading the alarm itself. */
  alarmVia?: 'sns' | 'poll' | 'rule';
  /** The Step Functions execution running this drill's page step. */
  execArn?: string;
  taskToken?: string;
  pageVia?: 'step-functions' | 'direct';
  pageTimedOut?: boolean;
  /** Started by the weekly EventBridge schedule rather than a person. */
  scheduled?: boolean;
  requests: number;
  errors: { at: string }[];
  alarmAt?: string;
  pagedAt?: string;
  pageAckAt?: string;
  pageAckBy?: string;
  pageError?: string;
  finishedAt?: string;
}

/** Alarm rule on the practice copy: 3 or more failed refunds within 60 seconds. */
export const ALARM_ERRORS = 3;
export const ALARM_WINDOW_MS = 60_000;
/** A page nobody acknowledges within this long is a broken link. */
export const PAGE_TIMEOUT_MS = 5 * 60_000;
/** CloudWatch evaluates once a minute, so a real alarm gets longer before a muted drill is graded. */
export const CW_MUTED_DEADLINE_MS = 4 * 60_000;
export const RULE_MUTED_DEADLINE_MS = 2 * ALARM_WINDOW_MS;

// ---- the practice copy: the sample shop's 4.2 refund logic, with the drill's fault switch ----
const PRICES: Record<string, number> = { mug: 1200, tee: 2500, sticker: 300 };
export function practiceRefund(fault: Fault | null, orderTotal = PRICES.tee, amount = 500) {
  if (fault === 'REFUNDS_ERRORS') throw new Error('Refund ledger unavailable');
  if (amount > orderTotal) throw new Error('Refund is more than what was paid');
  return { refunded: amount };
}

export function newDrill(id: string, now: Date, alarmMuted: boolean, alarmSource: 'cloudwatch' | 'rule' = 'rule'): DrillState {
  return { id, fault: 'REFUNDS_ERRORS', startedAt: now.toISOString(), alarmMuted, alarmSource, requests: 0, errors: [] };
}

/** Apply a CloudWatch alarm reading: it fires the drill's alarm only if it changed to ALARM after the drill started. */
export function applyAlarmReading(d: DrillState, r: { state: string; actionsEnabled: boolean; updatedAt: string } | null, now: Date): { state: DrillState; fired: boolean } {
  if (!r || d.alarmAt || r.state !== 'ALARM' || new Date(r.updatedAt).getTime() < new Date(d.startedAt).getTime()) return { state: d, fired: false };
  if (!r.actionsEnabled) return { state: d.mutedAlarmAt ? d : { ...d, mutedAlarmAt: now.toISOString() }, fired: false };
  return { state: { ...d, alarmAt: now.toISOString(), alarmVia: d.alarmVia ?? 'poll' }, fired: true };
}

/** One tick: send a request to the practice copy, then evaluate the alarm rule. Returns events to act on. */
export function tick(d: DrillState, now: Date): { state: DrillState; events: ('alarm' | 'page_timeout')[] } {
  if (d.finishedAt) return { state: d, events: [] };
  const s: DrillState = { ...d, errors: [...d.errors], requests: d.requests + 1 };
  const events: ('alarm' | 'page_timeout')[] = [];
  try {
    practiceRefund(s.fault);
  } catch {
    s.errors.push({ at: now.toISOString() });
  }
  const recent = s.errors.filter((e) => now.getTime() - new Date(e.at).getTime() <= ALARM_WINDOW_MS);
  if (s.alarmSource !== 'cloudwatch' && !s.alarmAt && !s.alarmMuted && recent.length >= ALARM_ERRORS) {
    s.alarmAt = now.toISOString();
    events.push('alarm');
  }
  const started = new Date(s.startedAt).getTime();
  const alarmDeadline = started + (s.alarmSource === 'cloudwatch' ? CW_MUTED_DEADLINE_MS : RULE_MUTED_DEADLINE_MS);
  const pageDeadline = s.pagedAt ? new Date(s.pagedAt).getTime() + PAGE_TIMEOUT_MS : Infinity;
  if ((s.alarmMuted && now.getTime() > alarmDeadline) || (s.pagedAt && !s.pageAckAt && now.getTime() > pageDeadline) || s.pageAckAt || s.pageError || s.pageTimedOut) {
    s.finishedAt = now.toISOString();
    if (s.pagedAt && !s.pageAckAt && !s.pageError && !s.pageTimedOut) events.push('page_timeout');
  }
  return { state: s, events };
}

const secs = (from: string, to?: string) => (to ? Math.round((new Date(to).getTime() - new Date(from).getTime()) / 1000) : undefined);

/** Turn the drill state plus the room's live signals into the chain and its grade. */
export function chainFor(d: DrillState, signals: Signal[], aiAvailable: boolean) {
  const sig = (id: string) => signals.find((s) => s.id === id);
  const runbook = sig('runbook');
  const owners = sig('owners-named');
  const oneWay = sig('one-way');
  const done = Boolean(d.finishedAt);
  const t = (to?: string) => secs(d.startedAt, to);

  const cw = d.alarmSource === 'cloudwatch';
  const which = cw ? 'CloudWatch alarm' : 'Refund errors alarm';
  const note = d.alarmNote ? ` ${d.alarmNote}` : '';
  const alarm: ChainLink = d.alarmAt
    ? { id: 'alarm', title: 'Alarm fires', status: 'ok', atSeconds: t(d.alarmAt), detail: `${which} fired after ${t(d.alarmAt)} s (${d.errors.length} failed refunds)${d.alarmVia === 'sns' ? ' and notified on-call through SNS' : ''}.${note}` }
    : d.alarmMuted
      ? { id: 'alarm', title: 'Alarm fires', status: done ? 'broken' : 'running', detail: done
          ? (d.mutedAlarmAt ? `The ${which} went off after ${t(d.mutedAlarmAt)} s, but its actions are muted: ${d.errors.length} refunds failed and nobody was told.` : `The refunds alarm is muted: ${d.errors.length} refunds failed and nobody was told.`)
          : `${d.errors.length} refunds failed so far…` }
      : { id: 'alarm', title: 'Alarm fires', status: 'running', detail: cw
          ? `${d.errors.length} failed refunds sent to CloudWatch; waiting for the alarm (it checks once a minute)…${note}`
          : `${d.errors.length} of ${ALARM_ERRORS} failed refunds needed to fire…${note}` };

  const page: ChainLink = d.pageAckAt
    ? { id: 'page', title: 'On-call answers', status: 'ok', atSeconds: t(d.pageAckAt), detail: `${d.pageAckBy ?? 'On-call'} answered the Slack page after ${t(d.pageAckAt)} s.` }
    : d.pageError
      ? { id: 'page', title: 'On-call answers', status: 'broken', detail: d.pageError }
      : d.pagedAt
        ? { id: 'page', title: 'On-call answers', status: done ? 'broken' : 'running', detail: done ? 'Paged in Slack, but nobody answered within 5 minutes.' : `Paged in Slack${d.pageVia === 'step-functions' ? ' by the Step Functions drill workflow' : ''}, waiting for "I'm on it"…` }
        : { id: 'page', title: 'On-call answers', status: d.alarmMuted ? 'not_reached' : 'running', detail: d.alarmAt ? 'Alarm sent to SNS; waiting for the page…' : 'Waiting for the alarm.' };

  const owner: ChainLink = owners?.colour === 'green' || owners?.colour === 'amber'
    ? { id: 'owner', title: 'Owner known', status: 'ok', detail: 'CODEOWNERS names an owner for the refunds code.' }
    : { id: 'owner', title: 'Owner known', status: owners?.colour === 'grey' ? (done ? 'broken' : 'running') : 'broken', detail: owners?.detail ?? 'No CODEOWNERS file.' };

  const runbookLink: ChainLink = runbook?.colour === 'green'
    ? { id: 'runbook', title: 'Runbook covers it', status: 'ok', detail: runbook.detail }
    : { id: 'runbook', title: 'Runbook covers it', status: runbook?.colour === 'grey' ? (done ? 'broken' : 'running') : 'broken', detail: runbook?.detail ?? 'No runbook found.' };

  const rollback: ChainLink = oneWay?.colour === 'red'
    ? { id: 'rollback', title: 'Rollback possible', status: 'broken', detail: oneWay.detail }
    : { id: 'rollback', title: 'Rollback possible', status: 'ok', detail: oneWay?.detail ?? 'No one-way changes.' };

  const fix: ChainLink = aiAvailable
    ? { id: 'fix', title: 'AI fix passes tests', status: 'waiting', detail: 'The Bedrock fix agent is waiting on quota. The last gap it found (refunds missing from the runbook) was fixed by Claude in PR #1, merged after 8 of 8 tests passed.' }
    : { id: 'fix', title: 'AI fix passes tests', status: 'waiting', detail: 'Waiting for Bedrock quota. The last gap it found (refunds missing from the runbook) was fixed by Claude in PR #1, merged after 8 of 8 tests passed.' };

  const links = [alarm, page, owner, runbookLink, rollback, fix];
  return { links: propagate(links), report: report(links), done };
}
