import { useCallback, useEffect, useState } from 'react';
import type { ChainLink, DrillReport } from './engine';

interface DrillView {
  drill: { id: string; startedAt: string; finishedAt: string | null; alarmMuted: boolean; requests: number; errors: number; paged: boolean } | null;
  links?: ChainLink[];
  report?: DrillReport;
  done?: boolean;
}

const STATUS_TEXT: Record<string, string> = { ok: 'held', slow: 'slow', broken: 'broke', not_reached: 'never reached', running: 'in progress', waiting: 'waiting' };

/** The live 2 a.m. fire drill. Polls while running; the server advances the drill on each poll. */
export function LiveDrill() {
  const [view, setView] = useState<DrillView>({ drill: null });
  const [error, setError] = useState<string | null>(null);

  const poll = useCallback(async () => {
    const r = await fetch('/api/drill', { cache: 'no-store' });
    if (r.ok) setView(await r.json());
  }, []);

  useEffect(() => { void poll(); }, [poll]);
  useEffect(() => {
    if (!view.drill || view.done) return;
    const t = setInterval(() => void poll(), 3000);
    return () => clearInterval(t);
  }, [view.drill, view.done, poll]);

  const start = async (alarmMuted: boolean) => {
    setError(null);
    const r = await fetch('/api/drill/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ alarmMuted }) });
    if (r.ok) setView(await r.json()); else setError((await r.json().catch(() => ({ error: 'Could not start' }))).error);
  };
  const stop = async () => { await fetch('/api/drill/stop', { method: 'POST' }); setView({ drill: null }); };

  const running = view.drill && !view.done;
  const elapsed = view.drill ? Math.round(((view.drill.finishedAt ? new Date(view.drill.finishedAt) : new Date()).getTime() - new Date(view.drill.startedAt).getTime()) / 1000) : 0;

  return (
    <section className="drill">
      <h2>2 a.m. fire drill: the refunds feature starts failing</h2>
      <p className="rule-note">Breaks a practice copy of checkout 4.2, then times every link a real incident would pass through. The on-call page goes to your Slack channel.</p>
      <div className="actions">
        <button disabled={Boolean(running)} onClick={() => void start(false)}>Run fire drill</button>
        <button disabled={Boolean(running)} onClick={() => void start(true)}>Run with the refunds alarm muted</button>
        {view.drill && <button onClick={() => void stop()}>Clear drill</button>}
      </div>
      {error && <p className="rule-note">{error}</p>}
      {view.drill && view.links && (
        <>
          <p className="rule-note">{running ? `Running for ${elapsed} s: ${view.drill.requests} refund requests sent, ${view.drill.errors} failed.` : `Finished after ${elapsed} s.`}</p>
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
        </>
      )}
    </section>
  );
}
