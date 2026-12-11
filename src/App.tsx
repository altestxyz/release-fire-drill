import { useMemo, useState } from 'react';
import {
  DEMO_NOW, DEMO_TZ, OWNERS, decide, forecast, initialSignals, nextSafeTime, report, signalsAtHour, tally,
  type ChainLink, type HourSlot, type Signal, type SignalGroup, type Verdict,
} from './engine';
import './App.css';
import { useLive } from './live';
import { LiveDrill } from './Drill';
import { Story } from './Story';
import { ClaudeRuns } from './ClaudeRuns';
import { JudgeSignIn } from './JudgeSignIn';
import { authFetch } from './auth';

const GROUPS: { id: SignalGroup; title: string }[] = [
  { id: 'health', title: 'Is production healthy right now?' },
  { id: 'people', title: 'Are the right people ready?' },
  { id: 'change', title: 'Is the change itself safe?' },
  { id: 'evidence', title: 'Is the evidence current?' },
  { id: 'timing', title: 'Is the timing safe?' },
];

const VERDICT_TEXT: Record<Verdict, string> = { GO: 'GO', HOLD: 'HOLD', CANT_TELL: "CAN'T TELL" };

const fmt = (d: Date, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: DEMO_TZ, ...opts }).format(d);

type Tab = 'room' | 'story';

function Tabs({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  return (
    <nav className="tabs" aria-label="Sections">
      <button className={tab === 'room' ? 'on' : ''} onClick={() => setTab('room')}>Readiness room</button>
      <button className={tab === 'story' ? 'on' : ''} onClick={() => setTab('story')}>How it works</button>
    </nav>
  );
}

export default function App() {
  const [tab, setTabState] = useState<Tab>(() => (location.hash === '#how-it-works' ? 'story' : 'room'));
  const setTab = (t: Tab) => { setTabState(t); history.replaceState(null, '', t === 'story' ? '#how-it-works' : location.pathname); window.scrollTo(0, 0); };
  const live = useLive();
  const [localSignedIn, setLocalSignedIn] = useState<Record<string, boolean>>({ checkout: true, payments: false, database: true });
  // Online, the roll call is shared by everyone viewing the room; offline it is local.
  const signedIn = live.online && live.room ? live.room.signoffs : localSignedIn;
  const setSignedIn = (next: Record<string, boolean>) => {
    if (live.online) {
      for (const id of Object.keys(next)) if (next[id] !== signedIn[id]) void live.setSignoff(id, next[id]);
    } else setLocalSignedIn(next);
  };
  const [testsRerun, setTestsRerun] = useState(false);
  const [runbookFixed, setRunbookFixed] = useState(false);
  const [alarmMuted, setAlarmMuted] = useState(false);
  const [booked, setBooked] = useState<HourSlot | null>(null);

  const liveSignals = live.online ? live.room?.signals : undefined;
  const signals = useMemo<Signal[]>(() => initialSignals(signedIn).map((seed) => {
    // Live signals from the server (GitHub, shared roll call) replace the seeded ones when online.
    const s = liveSignals?.find((l) => l.id === seed.id) ?? seed;
    if (testsRerun && (s.id === 'e2e' || s.id === 'late-changes')) {
      return { ...s, colour: 'green', detail: s.id === 'e2e' ? 'Passed on this exact commit, nothing skipped.' : 'No commits since the last full run.' };
    }
    if (runbookFixed && s.id === 'runbook') return { ...s, colour: 'green', detail: 'runbooks/checkout.md now covers refunds.' };
    if (alarmMuted && s.id === 'alarms') return { ...s, colour: 'amber', detail: 'The refunds error alarm is muted. Nobody will be told.' };
    return s;
  }), [signedIn, testsRerun, runbookFixed, alarmMuted, liveSignals]);

  const result = decide(signals);
  const count = tally(signals);
  const slots = useMemo(() => forecast(signals, signalsAtHour, DEMO_NOW), [signals]);
  const safe = nextSafeTime(slots);

  const chain: ChainLink[] = [
    { id: 'alarm', title: 'Alarm fires', status: alarmMuted ? 'broken' : 'ok', atSeconds: alarmMuted ? undefined : 40, detail: alarmMuted ? 'The alarm is muted.' : 'Refunds error alarm fired in 40 s.' },
    { id: 'page', title: 'On-call paged', status: 'ok', atSeconds: 70, detail: 'Priya was paged.' },
    { id: 'owner', title: 'Owner reached', status: 'ok', atSeconds: 300, detail: 'Dana owns checkout.' },
    { id: 'runbook', title: 'Runbook covers it', status: runbookFixed ? 'ok' : 'broken', atSeconds: runbookFixed ? 420 : undefined, detail: runbookFixed ? 'Refunds section found.' : 'The runbook never mentions refunds.' },
    { id: 'rollback', title: 'Rollback possible', status: 'ok', atSeconds: 600, detail: 'Migration is reversible.' },
    { id: 'fix', title: 'Agent fix passes tests', status: 'ok', atSeconds: 372, detail: 'Pull request passed all tests in 6 min 12 s.' },
  ];
  const drill = report(chain);

  if (tab === 'story') return (
    <main>
      <Tabs tab={tab} setTab={setTab} />
      <Story />
    </main>
  );

  return (
    <main>
      <Tabs tab={tab} setTab={setTab} />
      <header className={`verdict v-${result.verdict}`}>
        <div className="meta">
          <span className="demo-badge">Demo team · no sign-up</span>{' '}
          {live.online && <JudgeSignIn />}{' '}
          <span className="demo-badge">{live.online ? `Live${live.room?.fetchedAt ? ` · GitHub read ${new Date(live.room.fetchedAt).toLocaleTimeString()}` : ''}${live.room?.stale ? ' (stale)' : ''}` : 'Offline demo data'}</span>
          <h1>Checkout release 4.2 <small>adds refunds</small></h1>
          <p>{fmt(DEMO_NOW, { weekday: 'long', hour: 'numeric', minute: '2-digit' })} Pacific</p>
        </div>
        <div className="big">
          <div className="word">{VERDICT_TEXT[result.verdict]}</div>
          <div className="count">{count.green} of {count.total} signals green</div>
        </div>
      </header>

      <section className="why">
        <h2>{result.verdict === 'GO' ? 'Why GO' : 'Why not yet'}</h2>
        <ul>{result.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
        {result.watch.length > 0 && (<><h3>Watch</h3><ul>{result.watch.map((r) => <li key={r}>{r}</li>)}</ul></>)}
        {live.briefing && <p className="briefing"><strong>{live.briefingSource === 'rules' ? 'Summary' : 'AI briefing'}:</strong> {live.briefing}</p>}
        <p className="rule-note">Fixed rules decide the verdict. AI only explains it, and any sentence without a receipt is removed.</p>
        {live.briefingSource !== 'ai' && <details className="claude-details"><summary>See an AI briefing (Claude)</summary><ClaudeRuns compact /></details>}
      </section>

      <section className="rollcall">
        <h2>Owner roll call</h2>
        <div className="owners">
          {OWNERS.map((o) => (
            <button key={o.id} className={signedIn[o.id] ? 'in' : 'waiting'} onClick={() => setSignedIn({ ...signedIn, [o.id]: !signedIn[o.id] })}>
              <strong>{o.name}</strong><span>{o.area}</span><em>{signedIn[o.id] ? "I'm in" : 'Waiting'}</em>
            </button>
          ))}
        </div>
        <div className="actions">
          <button onClick={() => setTestsRerun(true)} disabled={testsRerun}>{testsRerun ? 'Tests rerun on this commit' : 'Rerun end-to-end tests on this commit'}</button>
          <button onClick={() => setRunbookFixed(!runbookFixed)}>{runbookFixed ? 'Undo runbook fix' : 'Add refunds to the runbook'}</button>
          {live.online && <button onClick={() => { void authFetch('/api/slack/post', { method: 'POST' }); }}>Post to Slack</button>}
          {live.online && <button onClick={() => { void live.resetDemo(); setTestsRerun(false); setRunbookFixed(false); setAlarmMuted(false); }}>Reset demo</button>}
          <button onClick={() => setAlarmMuted(!alarmMuted)}>{alarmMuted ? 'Unmute the refunds alarm' : 'Mute the refunds alarm'}</button>
        </div>
      </section>

      {GROUPS.map((g) => (
        <section key={g.id} className="group">
          <h2>{g.title}</h2>
          <div className="cards">
            {signals.filter((s) => s.group === g.id).map((s) => (
              <article key={s.id} className={`card c-${s.colour}`}>
                <header><span className="dot" />{s.title}{s.stopTheLine && <span className="stl" title="A red here stops the release">stop-the-line</span>}</header>
                <p>{s.detail}</p>
                <footer>
                  {s.receipts.map((r) => r.url ? <a key={r.label} href={r.url} target="_blank" rel="noreferrer">{r.label}</a> : <span key={r.label}>{r.label}</span>)}
                  {s.source === 'simulated' && <span className="sim">simulated</span>}
                </footer>
              </article>
            ))}
          </div>
        </section>
      ))}

      <section className="window">
        <h2>Next safe time</h2>
        {safe ? <p className="safe">{fmt(safe.start, { weekday: 'long', hour: 'numeric', minute: '2-digit' })} Pacific{' '}
          <button onClick={() => setBooked(safe)}>{booked ? 'Booked' : 'Book this slot'}</button></p> : <p>No safe hour in the next 7 days.</p>}
        <Heatmap slots={slots} />
      </section>

      {live.online ? <LiveDrill aws={live.room?.aws} /> : (
      <section className="drill">
        <h2>2 a.m. fire drill: refunds endpoint starts failing</h2>
        <ol className="chain">
          {drill && chain.map((l) => {
            const shown = l.id !== 'fix' && drill.firstBreak === 'alarm' && l.id !== 'alarm' ? 'not_reached' : l.status;
            return <li key={l.id} className={`link l-${shown}`}><strong>{l.title}</strong><span>{shown === 'not_reached' ? 'Never started: nobody was told.' : l.detail}</span></li>;
          })}
        </ol>
        <p className={`drill-verdict v-${drill.verdict}`}><strong>{drill.verdict}</strong> {drill.summary}</p>
        <p className="rule-note">Recorded drill. Live drills break a practice copy of the shop and open a real pull request.</p>
      </section>
      )}

      <footer className="foot">Built with AWS Amplify for the AWS Amplify Your Ideas competition. Times shown in the demo team's time zone.</footer>
    </main>
  );
}

function Heatmap({ slots }: { slots: HourSlot[] }) {
  const days: HourSlot[][] = [];
  for (const s of slots) {
    const key = fmt(s.start, { weekday: 'short', month: 'short', day: 'numeric' });
    const last = days[days.length - 1];
    if (last && fmt(last[0].start, { weekday: 'short', month: 'short', day: 'numeric' }) === key) last.push(s); else days.push([s]);
  }
  return (
    <div className="heatmap">
      {days.map((d) => (
        <div key={d[0].start.toISOString()} className="row">
          <span className="day">{fmt(d[0].start, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
          {d.map((s) => <span key={s.start.toISOString()} className={`hr h-${s.verdict}${s.verdict === 'GO' && s.clockConcerns.length ? ' h-watch' : ''}`}
            title={`${fmt(s.start, { hour: 'numeric' })}: ${s.verdict}${s.drivers.length ? ` (${s.drivers.join(', ')})` : ''}`} />)}
        </div>
      ))}
    </div>
  );
}
