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
  // The forecast assumes every owner says "I'm in" (people can fix that in minutes); everything else is held or re-timed.
  const slots = useMemo(() => forecast(signals.map((s) => (s.id === 'owners-in' ? { ...s, colour: 'green' as const } : s)), signalsAtHour, DEMO_NOW), [signals]);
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

  const shell = (body: React.ReactNode) => (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="logo" aria-hidden>◉</span> Release Fire Drill</div>
        <Tabs tab={tab} setTab={setTab} />
        <div className="topbar-right">
          {live.online && <JudgeSignIn />}
          <span className={`live-dot ${live.online ? 'on' : ''}`}>{live.online ? `Live${live.room?.fetchedAt ? ` · GitHub read ${new Date(live.room.fetchedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}${live.room?.stale ? ' (stale)' : ''}` : 'Offline demo data'}</span>
        </div>
      </header>
      <main>{body}</main>
      <footer className="foot">Built on AWS Amplify Gen 3 for the AWS Amplify Your Ideas hackathon · Demo team, no sign-up · Times in the demo team's time zone (Pacific)</footer>
    </div>
  );

  if (tab === 'story') return shell(<Story />);

  const groupTally = (g: SignalGroup) => tally(signals.filter((x) => x.group === g));

  return shell(
    <>
      <section className={`hero v-${result.verdict}`}>
        <div className="hero-main">
          <p className="eyebrow">Release readiness · {fmt(DEMO_NOW, { weekday: 'long', hour: 'numeric', minute: '2-digit' })} Pacific</p>
          <h1>Checkout 4.2 <span>adds refunds</span></h1>
          <p className="tagline">Should this release ship? Release Fire Drill reads the real evidence, then rehearses the 2 a.m. incident before it happens.</p>
          <h2 className="hero-q">{result.verdict === 'GO' ? 'Why it can go' : 'Why not yet'}</h2>
          <ul className="reasons">{result.reasons.slice(0, 3).map((r) => <li key={r}>{r}</li>)}</ul>
          {result.reasons.length > 3 && <p className="more">and {result.reasons.length - 3} more below</p>}
          {result.watch.length > 0 && <ul className="reasons watch">{result.watch.map((r) => <li key={r}>Watch: {r}</li>)}</ul>}
        </div>
        <div className="hero-side">
          <div className="word">{VERDICT_TEXT[result.verdict]}</div>
          <div className="tally-bar" aria-label={`${count.green} green, ${count.amber} amber, ${count.red} red, ${count.grey} unknown`}>
            {(['green', 'amber', 'red', 'grey'] as const).map((c) => count[c] > 0 && <span key={c} className={`seg s-${c}`} style={{ flexGrow: count[c] }} />)}
          </div>
          <div className="tally-text">{count.green} green · {count.amber} amber · {count.red} red{count.grey ? ` · ${count.grey} unknown` : ''}</div>
          <p className="rule-line">Fixed rules decide. AI only explains.</p>
        </div>
      </section>

      {live.online ? <LiveDrill aws={live.room?.aws} /> : (
      <section className="drill panel">
        <h2>2 a.m. fire drill: refunds endpoint starts failing</h2>
        <ol className="chain">
          {drill && chain.map((l) => {
            const shown = l.id !== 'fix' && drill.firstBreak === 'alarm' && l.id !== 'alarm' ? 'not_reached' : l.status;
            return <li key={l.id} className={`link l-${shown}`}><strong>{l.title}</strong><span>{shown === 'not_reached' ? 'Never started: nobody was told.' : l.detail}</span></li>;
          })}
        </ol>
        <p className={`drill-verdict v-${drill.verdict}`}><strong>{drill.verdict}</strong> {drill.summary}</p>
        <p className="rule-note">Recorded drill. Live drills break a practice copy of the shop and page on-call in Slack.</p>
      </section>
      )}

      <div className="two-up">
        <section className="panel">
          <h2>Briefing</h2>
          {live.briefing && live.briefingSource === 'ai'
            ? <p className="briefing">{live.briefing}</p>
            : <ClaudeRuns compact />}
          <p className="rule-note">Every sentence must cite a signal in [brackets], or it is removed before you see it.</p>
        </section>
        <section className="panel">
          <h2>Next safe time</h2>
          {safe ? <>
            <p className="safe">{fmt(safe.start, { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</p>
            <p className="rule-note">The first hour the same rules say GO with nothing on the clock against it, assuming every owner says "I'm in".</p>
            <button className="btn" onClick={() => setBooked(safe)}>{booked ? 'Booked ✓' : 'Book this slot'}</button>
          </> : <p>No safe hour in the next 7 days.</p>}
        </section>
      </div>


      <section className="panel">
        <h2>Owner roll call</h2>
        <p className="rule-note">Each owner of a changed area says "I'm in", here or with the button in Slack. Shared with everyone viewing the room.</p>
        <div className="owners">
          {OWNERS.map((o) => (
            <button key={o.id} className={signedIn[o.id] ? 'in' : 'waiting'} onClick={() => setSignedIn({ ...signedIn, [o.id]: !signedIn[o.id] })}>
              <strong>{o.name}</strong><span>{o.area}</span><em>{signedIn[o.id] ? "✓ I'm in" : 'Waiting'}</em>
            </button>
          ))}
        </div>
        <div className="actions">
          {live.online && <button className="btn" onClick={() => { void authFetch('/api/slack/post', { method: 'POST' }); }}>Post verdict to Slack</button>}
          {live.online && <button className="btn ghost" onClick={() => { void live.resetDemo(); setTestsRerun(false); setRunbookFixed(false); setAlarmMuted(false); }}>Reset demo</button>}
        </div>
        <details className="whatif">
          <summary>Try a what-if (only on your screen)</summary>
          <div className="actions">
            {(testsRerun || signals.find((x) => x.id === 'e2e')?.colour !== 'green') && <button className="btn ghost" onClick={() => setTestsRerun(!testsRerun)}>{testsRerun ? 'Undo: tests rerun' : 'What if the tests were rerun on this commit?'}</button>}
            {(runbookFixed || signals.find((x) => x.id === 'runbook')?.colour !== 'green') && <button className="btn ghost" onClick={() => setRunbookFixed(!runbookFixed)}>{runbookFixed ? 'Undo: runbook fixed' : 'What if the runbook covered refunds?'}</button>}
            <button className="btn ghost" onClick={() => setAlarmMuted(!alarmMuted)}>{alarmMuted ? 'Undo: alarm muted' : 'What if someone muted the refunds alarm?'}</button>
          </div>
        </details>
      </section>

      <h2 className="section-title">The evidence: {count.total} signals in five questions</h2>
      <p className="legend"><span className="pill c-green">green</span> fine <span className="pill c-amber">amber</span> a risk; three make a HOLD <span className="pill c-red">red</span> HOLD on its own if stop-the-line <span className="pill c-grey">grey</span> can't read it <span className="pill sim">simulated</span> stands in for a tool a demo team doesn't have</p>
      {GROUPS.map((g) => {
        const t = groupTally(g.id);
        return (
          <section key={g.id} className="group">
            <h3>{g.title} <span className="group-tally">{t.red ? `${t.red} red · ` : ''}{t.amber ? `${t.amber} amber · ` : ''}{t.green} green</span></h3>
            <div className="cards">
              {signals.filter((x) => x.group === g.id).map((x) => (
                <article key={x.id} className={`card c-${x.colour}`}>
                  <header><span className="dot" />{x.title}{x.stopTheLine && <span className="stl" title="A red here stops the release on its own">stop-the-line</span>}</header>
                  <p>{x.detail}</p>
                  <footer>
                    {x.receipts.map((r) => r.url ? <a key={r.label} href={r.url} target="_blank" rel="noreferrer">{r.label} ↗</a> : <span key={r.label}>{r.label}</span>)}
                    {x.source === 'simulated' && <span className="sim">simulated</span>}
                  </footer>
                </article>
              ))}
            </div>
          </section>
        );
      })}

      <section className="panel">
        <h2>Seven-day forecast</h2>
        <p className="rule-note">Each square is an hour, judged by the same rules. Bright green: GO with nothing on the clock. Dim green: GO with something to watch. Dark red: HOLD.</p>
        <Heatmap slots={slots} />
      </section>
    </>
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
