// The /api routes. Fixed rules decide; Bedrock only writes the briefing.
import { Hono } from 'hono';
import { collectGitHub } from '../src/collectors/github';
import { collectStatus } from '../src/collectors/status';
import { OWNERS, drillLabel, briefingKey, briefingPrompt, checkBriefing, decide, initialSignals, type Signal } from '../src/engine';
import type { DrillReportRow, SignoffRow, Store } from './store';
import { ownerFromAction, pageAckFromAction, pageMessage, verdictMessage, verifySlack } from './slack';
import { reportHtml } from './report';
import { applyAlarmReading, chainFor, newDrill, tick, type DrillState } from './drill';
import { consoleUrls, type AwsOps } from './aws';
import { PROTECTED, type AuthConfig } from './auth';
import { drillEvent, isSnsUrl, verifySns, type SnsEnvelope } from './sns';
import { alarmSignal, type AlarmPort, type AlarmReading } from './cloudwatch';

export const ROOM_ID = 'demo-checkout-4-2';
const GITHUB_SIGNALS = ['e2e', 'late-changes', 'owners-named', 'runbook', 'security', 'size', 'one-way', 'rollback', 'recent-release', 'status-pages'];

export interface Deps {
  store: Store;
  collect: () => Promise<Signal[]>;
  /** Returns raw model text, or null when AI is unavailable. */
  generate: ((prompt: string) => Promise<string>) | null;
  now?: () => Date;
  refreshSeconds?: number;
  maxAiCallsPerDay?: number;
  aiEnabled?: boolean;
  /** A real CloudWatch alarm; without one the drill uses its built-in alarm rule. */
  alarm?: AlarmPort | null;
  /** SNS, Step Functions and dashboard settings; each part is optional. */
  aws?: AwsOps;
  /** Checks an SNS message's AWS signature (injectable for tests). */
  verifySns?: (m: SnsEnvelope) => Promise<boolean>;
  /** Cognito judge sign-in; when set, state-changing buttons need a valid token. */
  auth?: AuthConfig | null;
  /** Visits an SNS subscription confirmation link. */
  confirmSns?: (url: string) => Promise<void>;
  slack?: { webhookUrl?: string; signingSecret?: string; appUrl?: string; post?: (url: string, body: unknown) => Promise<void> };
}

/** Only Slack's own hosts; anything else is refused without echoing the value, which may be a secret. */
export const isSlackUrl = (url: string | undefined): url is string =>
  typeof url === 'string' && /^https:\/\/hooks\.slack\.com\//.test(url);

const postJson = async (url: string, body: unknown) => {
  if (!isSlackUrl(url)) throw new Error('Refused: not a hooks.slack.com URL');
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`Slack answered ${r.status}`);
};

const DEFAULT_SIGNOFFS: Record<string, boolean> = { checkout: true, payments: false, database: true };

export function makeApp(deps: Deps) {
  const now = deps.now ?? (() => new Date());
  const refresh = (deps.refreshSeconds ?? 300) * 1000;
  const app = new Hono();

  /** GitHub signals, refreshed at most every few minutes and shared by all visitors. */
  async function liveSignals(): Promise<{ signals: Signal[]; fetchedAt: string | null; stale: boolean }> {
    const snap = await deps.store.getSnapshot(ROOM_ID);
    if (snap && now().getTime() - new Date(snap.fetchedAt).getTime() < refresh) return { ...snap, stale: false };
    try {
      const signals = await deps.collect();
      const fresh = { signals, fetchedAt: now().toISOString() };
      await deps.store.putSnapshot(ROOM_ID, fresh);
      return { ...fresh, stale: false };
    } catch (e) {
      console.error(JSON.stringify({ level: 'error', msg: 'github collect failed', error: String(e) }));
      return snap ? { ...snap, stale: true } : { signals: [], fetchedAt: null, stale: true };
    }
  }

  /** The alarm card reads CloudWatch at most every 30 seconds. */
  let alarmCache: { at: number; signal: Signal } | null = null;
  async function alarmCard(): Promise<Signal | null> {
    if (!deps.alarm) return null;
    if (alarmCache && now().getTime() - alarmCache.at < 30_000) return alarmCache.signal;
    let signal: Signal;
    try {
      signal = alarmSignal(await deps.alarm.read());
      // The only alarm here watches the drill's practice copy. If a drill ran in the last 15 minutes,
      // a firing alarm is the drill's own and says nothing about production.
      const d = await deps.store.getDrill(ROOM_ID).catch(() => null);
      const recent = d && (!d.finishedAt || now().getTime() - new Date(d.finishedAt).getTime() < 15 * 60_000);
      if (recent && signal.colour === 'red') {
        signal = { ...signal, colour: 'green', detail: 'Only the fire drill\'s practice alarm is firing; it clears by itself a few minutes after the drill. Production alarms are quiet.' };
      }
    } catch (e) {
      console.error(JSON.stringify({ level: 'error', msg: 'cloudwatch read failed', error: String(e) }));
      signal = alarmSignal(null, true);
    }
    alarmCache = { at: now().getTime(), signal };
    return signal;
  }

  async function roomState() {
    const [live, rows, alarm] = await Promise.all([liveSignals(), deps.store.getSignoffs(ROOM_ID), alarmCard()]);
    const signedIn = { ...DEFAULT_SIGNOFFS };
    for (const r of rows) signedIn[r.ownerId] = r.status === 'IN';
    const byId = new Map(live.signals.map((s) => [s.id, s]));
    const signals = initialSignals(signedIn).map((seed) => {
      if (seed.id === 'alarms' && alarm) return alarm;
      if (!GITHUB_SIGNALS.includes(seed.id)) return seed;
      const l = byId.get(seed.id);
      if (l) return l;
      return { ...seed, colour: 'grey' as const, detail: 'Could not read GitHub just now.' };
    });
    return { roomId: ROOM_ID, signals, verdict: decide(signals), signoffs: signedIn, fetchedAt: live.fetchedAt, stale: live.stale };
  }

  // Judges sign in with Cognito before changing shared state. Slack and SNS have their own signatures.
  app.use('/api/*', async (c, next) => {
    if (!deps.auth || c.req.method !== 'POST' || !PROTECTED.includes(c.req.path)) return next();
    const token = c.req.header('authorization')?.replace(/^Bearer\s+/i, '');
    const user = token ? await deps.auth.verify(token) : null;
    if (!user) return c.json({ error: 'Sign in as a judge to use this button.', signIn: true }, 401);
    return next();
  });

  app.get('/api/health', (c) => c.json({ ok: true }));
  app.get('/api/auth-config', (c) => c.json(deps.auth ? { required: true, region: deps.auth.region, clientId: deps.auth.clientId } : { required: false }));

  /** Tell the alerts topic when the verdict changes. The last verdict is kept in the database so restarts and extra instances agree. */
  const VERDICT_KEY = `last-verdict:${ROOM_ID}`;
  async function alertOnChange(verdict: string, reasons: string[]) {
    if (!deps.aws?.publishAlert) return;
    const prev = await deps.store.getBriefing(VERDICT_KEY).catch(() => null);
    if (prev === verdict) return;
    await deps.store.putBriefing(VERDICT_KEY, verdict).catch(() => undefined);
    if (!prev) return;
    await deps.aws.publishAlert(`Checkout 4.2 is now ${verdict} (was ${prev})`,
      [`Release readiness for Checkout 4.2 (refunds) changed from ${prev} to ${verdict}.`, '', ...reasons.map((r) => `- ${r}`), '', deps.slack?.appUrl ?? ''].join('\n'))
      .catch((e) => console.error(JSON.stringify({ level: 'error', msg: 'sns alert failed', error: String(e) })));
  }

  const awsLinks = () => {
    const a = deps.aws;
    if (!a) return {};
    const urls = consoleUrls(a.region);
    return {
      dashboardUrl: a.dashboardName ? urls.dashboard(a.dashboardName) : null,
      services: [deps.alarm && 'CloudWatch alarm', a.oncallTopicArn && 'SNS paging', a.alertsTopicArn && 'SNS verdict alerts', a.stateMachineArn && 'Step Functions drill workflow', a.dashboardName && 'CloudWatch dashboard'].filter(Boolean),
    };
  };

  app.get('/api/room', async (c) => {
    const st = await roomState();
    await alertOnChange(st.verdict.verdict, st.verdict.reasons ?? []);
    return c.json({ ...st, aws: awsLinks() });
  });

  app.post('/api/signoff', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { ownerId?: unknown; status?: unknown };
    const ownerId = String(body.ownerId ?? '');
    const status = body.status === 'IN' ? 'IN' : body.status === 'CONCERN' ? 'CONCERN' : 'WAITING';
    if (!OWNERS.some((o) => o.id === ownerId)) return c.json({ error: 'Unknown owner' }, 400);
    const row: SignoffRow = { ownerId, status, updatedAt: now().toISOString() };
    await deps.store.putSignoff(ROOM_ID, row);
    return c.json(await roomState());
  });

  app.post('/api/reset-demo', async (c) => {
    await deps.store.clearSignoffs(ROOM_ID);
    await deps.store.putDrill(ROOM_ID, null);
    return c.json(await roomState());
  });

  app.post('/api/briefing', async (c) => {
    const state = await roomState();
    const release = 'Checkout 4.2 (refunds)';
    const key = briefingKey(release, state.signals);
    const cached = await deps.store.getBriefing(key);
    if (cached) return c.json({ text: cached, source: 'cache' });
    const rulesOnly = { text: `Rules-only summary: ${state.verdict.reasons.slice(0, 3).join(' ')}`, source: 'rules' };
    const day = now().toISOString().slice(0, 10);
    if (!deps.generate || deps.aiEnabled === false) return c.json(rulesOnly);
    if ((await deps.store.getAiCalls(day)) >= (deps.maxAiCallsPerDay ?? 200)) return c.json({ ...rulesOnly, capped: true });
    await deps.store.countAiCall(day);
    try {
      const raw = await deps.generate(briefingPrompt(release, state.verdict, state.signals));
      const checked = checkBriefing(raw, state.signals);
      if (checked.kept === 0) return c.json(rulesOnly);
      await deps.store.putBriefing(key, checked.text);
      return c.json({ text: checked.text, source: 'ai', dropped: checked.dropped.length });
    } catch (e) {
      console.error(JSON.stringify({ level: 'error', msg: 'bedrock failed', error: String(e) }));
      return c.json(rulesOnly);
    }
  });

  const slackPost = deps.slack?.post ?? postJson;
  const summary = (st: Awaited<ReturnType<typeof roomState>>) =>
    verdictMessage({ release: 'Checkout 4.2 (refunds)', verdict: st.verdict, signoffs: st.signoffs, appUrl: deps.slack?.appUrl });

  /** Post the current verdict to the team's Slack channel. */
  let lastSlackPost = 0;
  app.post('/api/slack/post', async (c) => {
    const url = deps.slack?.webhookUrl;
    if (!url) return c.json({ error: 'Slack is not connected' }, 503);
    if (!deps.slack?.post && !isSlackUrl(url)) {
      console.error(JSON.stringify({ level: 'error', msg: 'SLACK_WEBHOOK_URL is not a hooks.slack.com URL (value not logged)' }));
      return c.json({ error: 'Slack webhook is misconfigured' }, 503);
    }
    // Public demo: at most one post a minute, so a shared link cannot flood the channel.
    if (now().getTime() - lastSlackPost < 60_000) return c.json({ error: 'Posted less than a minute ago' }, 429);
    lastSlackPost = now().getTime();
    try {
      await slackPost(url, summary(await roomState()));
    } catch {
      console.error(JSON.stringify({ level: 'error', msg: 'slack post failed' }));
      return c.json({ error: 'Slack post failed' }, 502);
    }
    return c.json({ ok: true });
  });

  /** Slack calls this when someone taps "I'm in" in the channel. */
  app.post('/api/slack/actions', async (c) => {
    const raw = await c.req.text();
    const secret = deps.slack?.signingSecret;
    if (!secret || !verifySlack(secret, c.req.header('x-slack-request-timestamp'), raw, c.req.header('x-slack-signature'), Math.floor(now().getTime() / 1000))) {
      return c.json({ error: 'bad signature' }, 401);
    }
    const ack = pageAckFromAction(raw);
    if (ack) {
      const d = await deps.store.getDrill(ROOM_ID);
      if (d && d.id === ack.drillId && d.finishedAt) {
        // Too late: the drill is graded and its report saved. Say so instead of rewriting history.
        if (ack.responseUrl && (deps.slack?.post || isSlackUrl(ack.responseUrl))) {
          await slackPost(ack.responseUrl, { replace_original: false, response_type: 'ephemeral', text: 'This drill already ended: nobody answered in time, and that is in the report.' }).catch(() => undefined);
        }
        return c.body(null, 200);
      }
      if (d && d.id === ack.drillId && d.pagedAt && !d.pageAckAt) {
        await saveDrill({ ...d, pageAckAt: now().toISOString(), pageAckBy: ack.user ?? 'On-call' });
        if (d.taskToken && deps.aws?.sendTaskSuccess) {
          await deps.aws.sendTaskSuccess(d.taskToken, { answeredBy: ack.user ?? 'On-call', at: now().toISOString() })
            .catch((e) => console.error(JSON.stringify({ level: 'error', msg: 'step functions task success failed', error: String(e) })));
        }
        if (ack.responseUrl && (deps.slack?.post || isSlackUrl(ack.responseUrl))) {
          await slackPost(ack.responseUrl, { replace_original: true, text: `DRILL (${drillLabel(ack.drillId)}): ${ack.user ?? 'On-call'} is on it.` }).catch(() => undefined);
        }
      }
      return c.body(null, 200);
    }
    const action = ownerFromAction(raw);
    if (!action) return c.body(null, 200);
    await deps.store.putSignoff(ROOM_ID, { ownerId: action.ownerId, status: 'IN', updatedAt: now().toISOString() });
    if (action.responseUrl && (deps.slack?.post || isSlackUrl(action.responseUrl))) {
      await slackPost(action.responseUrl, { replace_original: true, ...summary(await roomState()) }).catch(() =>
        console.error(JSON.stringify({ level: 'error', msg: 'slack message update failed' })));
    }
    return c.body(null, 200);
  });

  // ---- the live fire drill ----
  const SNS_GRACE_MS = 60_000;

  /** Fields that only ever go from unset to set. Another request (a Slack tap, an SNS message) may have set
   *  one while this request was busy with CloudWatch, so re-read before saving and never drop them. */
  const ONE_WAY: (keyof DrillState)[] = ['alarmAt', 'alarmVia', 'mutedAlarmAt', 'execArn', 'taskToken', 'pagedAt', 'pageVia', 'pageError', 'pageAckAt', 'pageAckBy', 'pageTimedOut'];
  async function saveDrill(next: DrillState) {
    const fresh = await deps.store.getDrill(ROOM_ID);
    let merged = next;
    if (fresh && fresh.id === next.id) {
      for (const k of ONE_WAY) {
        if (merged[k] === undefined && fresh[k] !== undefined) merged = { ...merged, [k]: fresh[k] };
      }
    }
    await deps.store.putDrill(ROOM_ID, merged);
    return merged;
  }

  /** Post the drill page to Slack; returns the drill with the outcome recorded. */
  async function sendPage(d: DrillState, via: 'step-functions' | 'direct'): Promise<DrillState> {
    let next: DrillState = { ...d, pagedAt: now().toISOString(), pageVia: via };
    const url = deps.slack?.webhookUrl;
    if (url && (deps.slack?.post || isSlackUrl(url))) {
      const runbook = (await roomState()).signals.find((x) => x.id === 'runbook')?.receipts[0]?.url;
      await slackPost(url, pageMessage({ drillId: next.id, label: drillLabel(next.id, next.scheduled), onCall: 'Priya (week 1 on call)', errors: next.errors.length, runbookUrl: runbook }))
        .catch(() => { next = { ...next, pageError: 'The Slack page could not be sent.' }; });
    } else {
      next = { ...next, pageError: 'No pager is connected, so nobody could be paged.' };
    }
    return next;
  }

  /** The alarm has fired: hand the page to Step Functions if it is set up, otherwise page directly. */
  async function onAlarm(d: DrillState): Promise<DrillState> {
    if (deps.aws?.startDrillWorkflow && !d.execArn) {
      try {
        return { ...d, execArn: await deps.aws.startDrillWorkflow(d.id) };
      } catch (e) {
        console.error(JSON.stringify({ level: 'error', msg: 'step functions start failed', error: String(e) }));
        return sendPage({ ...d, alarmNote: `${d.alarmNote ?? ''} (Step Functions could not start, so the app paged directly.)`.trim() }, 'direct');
      }
    }
    return sendPage(d, 'direct');
  }

  async function finishIfDone(before: DrillState | null, after: DrillState) {
    if (!after.finishedAt || before?.finishedAt) return;
    const chain = chainFor(after, (await roomState()).signals, Boolean(deps.generate));
    await deps.store.saveReport({ id: after.id, roomId: ROOM_ID, finishedAt: after.finishedAt, verdict: chain.report.verdict, report: { drill: after, ...chain } })
      .catch((e) => console.error(JSON.stringify({ level: 'error', msg: 'save report failed', error: String(e) })));
  }

  const drillView = async () => {
    const d = await deps.store.getDrill(ROOM_ID);
    if (!d) return { drill: null };
    const st = await roomState();
    const chain = chainFor(d, st.signals, Boolean(deps.generate));
    const urls = deps.aws ? consoleUrls(deps.aws.region) : null;
    return {
      drill: {
        id: d.id, label: drillLabel(d.id, d.scheduled), startedAt: d.startedAt, finishedAt: d.finishedAt ?? null, alarmMuted: d.alarmMuted, requests: d.requests, errors: d.errors.length, paged: Boolean(d.pagedAt),
        alarmSource: d.alarmSource ?? 'rule', alarmVia: d.alarmVia ?? null, pageVia: d.pageVia ?? null,
        workflowUrl: d.execArn && urls ? urls.execution(d.execArn) : null,
        reportUrl: d.finishedAt ? `/api/reports/${d.id}` : null,
      },
      ...chain,
    };
  };

  /** Start a drill; returns false if one is already running. */
  async function startDrill(muted: boolean, scheduled = false): Promise<boolean> {
    const existing = await deps.store.getDrill(ROOM_ID);
    if (existing && !existing.finishedAt && now().getTime() - new Date(existing.startedAt).getTime() < 10 * 60_000) return false;
    let d = newDrill(`drill-${now().getTime().toString(36)}`, now(), muted, deps.alarm ? 'cloudwatch' : 'rule');
    if (scheduled) d = { ...d, scheduled: true };
    if (deps.alarm) {
      try {
        await deps.alarm.setActions(!muted);
        await deps.alarm.reset();
        d = { ...d, startedAt: now().toISOString() };
      } catch (e) {
        console.error(JSON.stringify({ level: 'error', msg: 'cloudwatch set actions failed', error: String(e) }));
        d = { ...d, alarmSource: 'rule', alarmNote: '(CloudWatch could not be reached, so the built-in alarm rule was used.)' };
      }
    }
    alarmCache = null;
    await deps.store.putDrill(ROOM_ID, d);
    return true;
  }

  app.post('/api/drill/start', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { alarmMuted?: unknown };
    if (!(await startDrill(body.alarmMuted === true))) return c.json({ error: 'A drill is already running' }, 409);
    return c.json(await drillView());
  });

  /** One step of the running drill: a page poll or a scheduled tick from Step Functions. */
  async function advanceDrill() {
    const d = await deps.store.getDrill(ROOM_ID);
    if (d && !d.finishedAt) {
      const { state, events } = tick(d, now());
      let next: DrillState = state;
      if (next.alarmSource === 'cloudwatch' && deps.alarm && !next.finishedAt) {
        try {
          await deps.alarm.recordErrors(next.errors.length - d.errors.length);
          if (!next.alarmAt) {
            const reading: AlarmReading | null = await deps.alarm.read();
            const r = applyAlarmReading(next, reading, now());
            next = r.state;
            if (r.fired) events.push('alarm');
          }
        } catch (e) {
          console.error(JSON.stringify({ level: 'error', msg: 'cloudwatch drill step failed', error: String(e) }));
          next = { ...next, alarmSource: 'rule', alarmNote: '(CloudWatch could not be reached, so the built-in alarm rule took over.)' };
        }
      }
      const viaSns = Boolean(deps.aws?.oncallTopicArn) && next.alarmSource === 'cloudwatch';
      if (events.includes('alarm') && !viaSns) next = await onAlarm({ ...next, alarmVia: next.alarmVia ?? 'rule' });
      // With SNS, the alarm's own action starts the page. If SNS has not arrived in time, page directly.
      if (viaSns && next.alarmAt && !next.pagedAt && !next.execArn && now().getTime() - new Date(next.alarmAt).getTime() > SNS_GRACE_MS) {
        next = await onAlarm({ ...next, alarmNote: `${next.alarmNote ?? ''} (SNS did not deliver within 60 s, so the app paged directly.)`.trim() });
      }
      if (next.finishedAt && next.alarmMuted && deps.alarm) await deps.alarm.setActions(true).catch(() => undefined);
      next = await saveDrill(next);
      await finishIfDone(d, next);
    }
  }

  app.get('/api/drill', async (c) => {
    await advanceDrill();
    return c.json(await drillView());
  });

  app.post('/api/drill/stop', async (c) => {
    if (deps.alarm) await deps.alarm.setActions(true).catch(() => undefined);
    alarmCache = null;
    await deps.store.putDrill(ROOM_ID, null);
    return c.json({ drill: null });
  });

  // ---- SNS: the alarm's action and the Step Functions page arrive here ----
  app.post('/api/sns', async (c) => {
    const topics = [deps.aws?.oncallTopicArn].filter((t): t is string => Boolean(t));
    if (!topics.length) return c.json({ error: 'SNS is not set up' }, 404);
    let m: SnsEnvelope;
    try { m = JSON.parse(await c.req.text()); } catch { return c.json({ error: 'bad body' }, 400); }
    const ok = await (deps.verifySns ?? ((x: SnsEnvelope) => verifySns(x, { topicArns: topics })))(m).catch(() => false);
    if (!ok) return c.json({ error: 'bad signature' }, 401);
    if (m.Type === 'SubscriptionConfirmation') {
      if (!isSnsUrl(m.SubscribeURL, 'subscribe')) return c.json({ error: 'bad subscribe url' }, 400);
      await (deps.confirmSns ?? (async (u: string) => { await fetch(u); }))(m.SubscribeURL!);
      return c.json({ ok: true });
    }
    if (m.Type !== 'Notification') return c.json({ ok: true });
    const ev = drillEvent(m.Message);
    if (ev.kind === 'start_drill') return c.json({ ok: true, started: await startDrill(ev.alarmMuted, true) });
    if (ev.kind === 'tick') { await advanceDrill(); return c.json({ ok: true }); }
    const d = await deps.store.getDrill(ROOM_ID);
    if (!d || d.finishedAt) return c.json({ ok: true, ignored: 'no running drill' });
    let next = d;
    if (ev.kind === 'alarm' && ev.state === 'ALARM' && ev.alarmName === deps.alarm?.name && !d.alarmMuted) {
      if (!d.alarmAt) next = { ...next, alarmAt: now().toISOString(), alarmVia: 'sns' };
      else next = { ...next, alarmVia: 'sns' };
      if (!next.pagedAt && !next.execArn) next = await onAlarm(next);
    } else if (ev.kind === 'page' && ev.drillId === d.id && !d.pagedAt) {
      next = await sendPage({ ...next, taskToken: ev.taskToken }, 'step-functions');
    } else if (ev.kind === 'page_timeout' && ev.drillId === d.id && !d.pageAckAt) {
      next = { ...next, pageTimedOut: true, finishedAt: now().toISOString() };
    } else {
      return c.json({ ok: true, ignored: ev.kind });
    }
    next = await saveDrill(next);
    await finishIfDone(d, next);
    return c.json({ ok: true });
  });

  // ---- drill reports, kept in the app's database ----
  app.get('/api/reports', async (c) => c.json({
    reports: (await deps.store.listReports(ROOM_ID, 20)).map((r) => ({ ...r, label: drillLabel(r.id, r.scheduled) })),
  }));

  /** Bring saved reports across from another environment's database (judge only). */
  app.post('/api/reports/import', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { reports?: DrillReportRow[] } | null;
    const rows = (body?.reports ?? []).filter((r) => r && /^drill-[0-9a-z]+$/.test(r.id) && r.finishedAt && r.verdict && r.report).slice(0, 50);
    for (const r of rows) await deps.store.saveReport({ id: r.id, roomId: ROOM_ID, finishedAt: r.finishedAt, verdict: r.verdict, report: r.report });
    return c.json({ imported: rows.length });
  });

  app.get('/api/reports/:id', async (c) => {
    const r = await deps.store.getReport(c.req.param('id'));
    if (!r) return c.json({ error: 'Not found' }, 404);
    if (c.req.query('format') === 'json') {
      const rep = r.report as { drill?: Record<string, unknown>; links?: { detail: string }[] };
      const drill = rep.drill ? { ...rep.drill, pageAckBy: undefined, taskToken: undefined } : undefined;
      const links = rep.links?.map((l) => ({ ...l, detail: l.detail.replace(/^\S+ answered the Slack page/, 'On-call answered the Slack page') }));
      return c.json({ ...r, report: { ...rep, drill, links } });
    }
    return c.html(reportHtml(r));
  });

  return app;
}

export function githubCollector(token?: string) {
  return async () => [...await collectGitHub({
    repo: process.env.SHOP_REPO ?? 'altestxyz/fire-drill-demo-shop',
    baseRef: process.env.SHOP_BASE_REF ?? 'stable-4.1',
    headRef: process.env.SHOP_HEAD_REF ?? 'release-4.2',
    feature: 'refunds',
    runbookPath: 'runbooks/checkout.md',
    token,
  }), await collectStatus()];
}
