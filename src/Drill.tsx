import { useCallback, useEffect, useState } from 'react';
import type { ChainLink, DrillReport } from './engine';
import { authFetch, useJudge } from './auth';
import { ClaudeRuns } from './ClaudeRuns';

interface DrillView {
  drill: {
    id: string; label?: string; startedAt: string; finishedAt: string | null; alarmMuted: boolean; requests: number; errors: number; paged: boolean;
    alarmSource?: string; workflowUrl?: string | null; reportUrl?: string | null;
  } | null;
  links?: ChainLink[];
  report?: DrillReport;
  done?: boolean;
}

const STATUS_TEXT: Record<string, string> = { ok: 'held', slow: 'slow', broken: 'broke', not_reached: 'never reached', running: 'in progress', waiting: 'waiting' };

/** The live 2 a.m. fire drill. Polls while running; the server advances the drill on each poll. */
interface ReportRow { id: string; label?: string; finishedAt: string; verdict: string }

export function LiveDrill({ aws }: { aws?: { dashboardUrl?: string | null; services?: string[] } }) {
  const [view, setView] = useState<DrillView>({ drill: null });
  const [reports, setReports] = useState<ReportRow[]>([]);
  const { canAct } = useJudge();
  const loadReports = useCallback(async () => {
    const r = await fetch('/api/reports', { cache: 'no-store' }).catch(() => null);
    if (r?.ok) setReports((await r.json()).reports ?? []);
  }, []);
  useEffect(() => { void loadReports(); }, [loadReports]);
  const [error, setError] = useState<string | null>(null);
  // With no drill running, show the latest finished one so a first-time visitor sees a result straight away.
  const [latest, setLatest] = useState<{ label?: string; links: ChainLink[]; report: DrillReport } | null>(null);
  useEffect(() => {
    const first = reports[0];
    if (!first) return;
    fetch(`/api/reports/${first.id}?format=json`).then((r) => (r.ok ? r.json() : null)).then((r) => {
      if (r?.report?.links) setLatest({ label: first.label, links: r.report.links, report: r.report.report });
    }).catch(() => undefined);
  }, [reports]);

  const poll = useCallback(async () => {
    const r = await fetch('/api/drill', { cache: 'no-store' });
    if (r.ok) setView(await r.json());
  }, []);

  useEffect(() => { void poll(); }, [poll]);
  useEffect(() => { if (view.done) void loadReports(); }, [view.done, loadReports]);
  useEffect(() => {
    if (!view.drill || view.done) return;
    const t = setInterval(() => void poll(), 3000);
    return () => clearInterval(t);
  }, [view.drill, view.done, poll]);

  const start = async (alarmMuted: boolean) => {
    setError(null);
    const r = await authFetch('/api/drill/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ alarmMuted }) });
    if (r.ok) setView(await r.json()); else setError((await r.json().catch(() => ({ error: 'Could not start' }))).error);
  };
  const stop = async () => { await authFetch('/api/drill/stop', { method: 'POST' }); setView({ drill: null }); };

  const running = view.drill && !view.done;
  const elapsed = view.drill ? Math.round(((view.drill.finishedAt ? new Date(view.drill.finishedAt) : new Date()).getTime() - new Date(view.drill.startedAt).getTime()) / 1000) : 0;

  return (
    <section className="drill">
      <h2>2 a.m. fire drill: the refunds feature starts failing</h2>
      <p className="rule-note">Breaks a practice copy of checkout 4.2, then times every link a real incident would pass through. The on-call page goes to your Slack channel.</p>
      <div className="actions">
        <button disabled={Boolean(running) || !canAct} onClick={() => void start(false)}>Run fire drill</button>
        <button disabled={Boolean(running) || !canAct} onClick={() => void start(true)}>Run with the refunds alarm muted</button>
        {!canAct && <span className="rule-note">Judges: sign in at the top to run a drill.</span>}
        {view.drill && canAct && <button onClick={() => void stop()}>Clear drill</button>}
      </div>
      {aws?.services && aws.services.length > 0 && (
        <p className="rule-note aws-line">Runs on AWS: {aws.services.join(' · ')}{aws.dashboardUrl && <> · <a href={aws.dashboardUrl} target="_blank" rel="noreferrer">dashboard</a> (AWS sign-in)</>}</p>
      )}
      {error && <p className="rule-note">{error}</p>}
      {view.drill && view.links && (
        <>
          {view.drill.label && <h3 className="drill-label">{view.drill.label}</h3>}
          <p className="rule-note">{running ? `Running for ${elapsed} s: ${view.drill.requests} refund requests sent, ${view.drill.errors} failed.${view.drill.alarmSource === 'cloudwatch' && !view.links.find((l) => l.id === 'alarm' && l.status === 'ok') ? ' CloudWatch checks the alarm once a minute, so the alarm and the Slack page usually take 1 to 2 minutes.' : ''}` : `Finished after ${elapsed} s.`}</p>
          <ol className="chain">
            {view.links.map((l) => (
              <li key={l.id} className={`link l-${l.status}`}>
                <strong>{l.title}</strong>
                <em>{STATUS_TEXT[l.status]}{l.atSeconds !== undefined ? ` · ${l.atSeconds} s` : ''}</em>
                <span>{l.detail}</span>
              </li>
            ))}
          </ol>
          {view.done && view.report && <p className={`drill-verdict v-${view.report.verdict}`}><strong>{view.report.verdict}</strong> {view.report.summary}</p>}
          <p className="rule-note">
            {view.drill.workflowUrl && <><a href={view.drill.workflowUrl} target="_blank" rel="noreferrer">Step Functions run</a> (AWS sign-in)</>}
            {view.drill.workflowUrl && view.drill.reportUrl && ' · '}
            {view.drill.reportUrl && <a href={view.drill.reportUrl} target="_blank" rel="noreferrer">Drill report</a>}
          </p>
        </>
      )}
      {!view.drill && latest && (
        <div className="latest">
          <h3 className="drill-label">Latest: {latest.label} <a href={`/api/reports/${reports[0].id}`} target="_blank" rel="noreferrer">report ↗</a></h3>
          <ol className="chain">
            {latest.links.map((l) => (
              <li key={l.id} className={`link l-${l.status}`}>
                <strong>{l.title}</strong>
                <em>{STATUS_TEXT[l.status]}{l.atSeconds !== undefined ? ` · ${l.atSeconds} s` : ''}</em>
                <span>{l.detail}</span>
              </li>
            ))}
          </ol>
          {latest.report && <p className={`drill-verdict v-${latest.report.verdict}`}><strong>{latest.report.verdict}</strong> {latest.report.summary}</p>}
        </div>
      )}
      {view.done && view.report?.firstBreak && (
        <details className="claude-details"><summary>What the fix agent drafted (Claude)</summary><ClaudeRuns /></details>
      )}
      {reports.length > 0 && (
        <details className="past-drills">
          <summary>All past drills ({reports.length}, {reports.filter((r) => r.verdict === 'GO').length} GO)</summary>
          <ul>
            {reports.map((r) => (
              <li key={r.id}><a href={`/api/reports/${r.id}`} target="_blank" rel="noreferrer">{r.label ?? new Date(r.finishedAt).toLocaleString()}</a> · <strong className={`v-${r.verdict}`}>{r.verdict}</strong></li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
