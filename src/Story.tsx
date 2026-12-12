import { ClaudeRuns } from './ClaudeRuns';
// The "How it works" tab: the story, how to read the room, what each part does,
// the architecture, and exactly what is stored. Written for a first-time visitor or judge.

const FEATURES: { name: string; aws?: string; what: string; why: string }[] = [
  { name: 'The verdict: GO, HOLD or CAN\'T TELL', what: 'Fixed rules read 18 signals. A red stop-the-line signal means HOLD; a grey one means CAN\'T TELL; any red or three ambers mean HOLD; otherwise GO with a watch list.',
    why: 'Release calls are usually made from memory in a chat thread. Here the call is the same every time, and every reason links to its evidence.' },
  { name: 'End-to-end tests on the exact commit', what: 'Reads GitHub Actions for the release branch. Green only if the tests passed on the commit being shipped, not an older one.',
    why: 'The most common false comfort: "tests are green" when they ran before the last three commits.' },
  { name: 'Late changes', what: 'Counts commits that landed after the last full test run.',
    why: 'Late commits are where Friday surprises come from. They count as a risk, and three risks add up to a HOLD.' },
  { name: 'Runbook check', what: 'Opens the service\'s runbook in GitHub and checks it mentions the new feature (refunds) and has roll-back steps.',
    why: 'At 2 a.m. the on-call engineer has the runbook and nothing else. A runbook that never mentions the new feature is where the drill breaks.' },
  { name: 'Owners named and in the room', what: 'Matches every changed file to CODEOWNERS, and asks each owner to say "I\'m in" (here or with a Slack button).',
    why: 'Unowned files mean nobody gets called when they break. Owners who haven\'t said "I\'m in" may be offline when it matters.' },
  { name: 'Rollback ready and one-way changes', what: 'Every database migration needs a matching down file; the runbook needs a roll-back section.',
    why: 'If you can\'t undo it, you need a higher bar to ship it.' },
  { name: 'Security, size, outside services, recent release', what: 'Dependabot alerts, how many files and areas changed, GitHub and Slack status pages, and when the last release shipped.',
    why: 'Small, real checks that each catch one way a release goes wrong.' },
  { name: 'Next safe time', what: 'Forecasts the verdict hour by hour and avoids late nights, weekends and holidays (Monday is a holiday in the demo).',
    why: 'A HOLD is more useful when it says when you can go.' },
  { name: 'The 2 a.m. fire drill', aws: 'CloudWatch · SNS · Step Functions', what: 'Breaks a practice copy of the release on purpose. Failed refunds are sent to CloudWatch as a metric; a real CloudWatch alarm fires; its action publishes to SNS; SNS starts a Step Functions workflow that pages on-call in Slack and waits for "I\'m on it" for 5 minutes. Then it checks owner, runbook and rollback, and grades the chain.',
    why: 'Readiness checklists say what should happen. The drill proves what does happen, and times each link.' },
  { name: 'Muted-alarm drill', aws: 'CloudWatch DisableAlarmActions', what: 'Runs the same drill with the alarm\'s actions switched off, the way a noisy alarm gets silenced at 2 a.m.',
    why: 'Shows the cost of a muted alarm: refunds fail and nobody is told. The alarm is switched back on afterwards.' },
  { name: 'Scheduled drills', aws: 'EventBridge Scheduler · Step Functions', what: 'Every Friday at 3 pm Pacific a schedule starts a workflow that runs the whole drill with nobody watching.',
    why: 'Readiness decays. A weekly drill catches a runbook or on-call gap before a real release does.' },
  { name: 'Verdict alerts and dashboard', aws: 'SNS · CloudWatch dashboard', what: 'When the verdict changes, subscribers get an email. A dashboard shows failed refunds, the alarm, drill workflows and pages.',
    why: 'People who aren\'t watching the room still hear when GO turns to HOLD.' },
  { name: 'Drill reports', aws: 'Amplify Gen 3 Postgres', what: 'Every finished drill is saved with its chain, timings and verdict, and has a printable page.',
    why: 'Evidence for the next release review, and a trend over time.' },
  { name: 'AI briefing and fix agent', aws: 'Amazon Bedrock (pending)', what: 'AI writes a short briefing from the signals. Every sentence must cite a signal or it is removed. After a drill, an agent drafts the fix (runbook section and code) and runs the tests.',
    why: 'AI explains and drafts; it never makes the call. The rules decide.' },
  { name: 'Judge sign-in', aws: 'Amazon Cognito', what: 'Anyone can read the room. Buttons that change shared state need a judge login.',
    why: 'Keeps a public demo usable when several people try it at once.' },
];

const STORED: { table: string; holds: string }[] = [
  { table: 'signal_snapshots', holds: 'The last GitHub reading for the room (signals with colours, details and receipt links), refreshed at most every 5 minutes.' },
  { table: 'signoffs', holds: 'Each owner\'s "I\'m in" status and when it changed.' },
  { table: 'drills', holds: 'The drill in progress: when it started, requests sent, failures, alarm/page times, the Step Functions execution and task token.' },
  { table: 'drill_reports', holds: 'Finished drills: the full chain, timings and verdict.' },
  { table: 'briefings', holds: 'Cached AI briefings (keyed by the signal colours), and the last verdict used for alerts.' },
  { table: 'ai_usage', holds: 'AI calls per day, capped at 200 to protect the budget.' },
];

export function Story() {
  return (
    <div className="story">
      <section>
        <h2>The story</h2>
        <p className="lead">It's 3:40 pm on a Friday. Checkout 4.2 adds refunds. The tests are green, the team wants to ship, and Monday is a holiday.
          Should it go out?</p>
        <p>Most teams answer that from memory in a chat thread. <strong>Release Fire Drill</strong> answers it with evidence:
          it reads the real repository, checks the people and the timing, and then <em>rehearses the 2 a.m. incident</em> before it happens:
          it breaks a practice copy, lets a real CloudWatch alarm fire, pages on-call in Slack through SNS and Step Functions, and times every link.</p>
        <p>In this demo the first drill found the gap a checklist would miss: <strong>the checkout runbook never mentioned refunds</strong>. The alarm fired and
          on-call answered, but they would have opened a runbook that couldn't help them. Claude drafted the fix (a pause switch for refunds and a refunds
          runbook section), the tests passed, and a human merged it. The room picked it up on its own: the runbook, end-to-end and late-changes cards turned green.
          The next drill was the first GO. The room may still say HOLD for people or timing reasons, such as an owner who hasn't said "I'm in" on a Friday before a holiday, and it tells you when the next safe slot is.</p>
      </section>

      <section>
        <h2>How to read the room</h2>
        <ol>
          <li><strong>The banner</strong> is the verdict and how many signals are green.</li>
          <li><strong>Why not yet</strong> lists the reasons, most important first. The briefing below it is written by AI and every sentence cites a signal.</li>
          <li><strong>Signal cards</strong> are grouped by question. Colour is the state; <em>stop-the-line</em> means a red here stops the release on its own; links are the receipts.
            Cards marked <em>simulated</em> stand in for systems a demo team doesn't have (incident tool, on-call rota, calendar).</li>
          <li><strong>Next safe time</strong> shows the forecast hour by hour.</li>
          <li><strong>The fire drill</strong> runs the incident rehearsal. Try both buttons, then open the report.</li>
        </ol>
        <p>Things to try: tap "I'm in" for an owner, mute the refunds alarm, run a drill, open the Step Functions run or the dashboard, or post the verdict to Slack.</p>
      </section>

      <section>
        <h2>What each part does, and why it matters</h2>
        <div className="features">
          {FEATURES.map((f) => (
            <article key={f.name}>
              <h3>{f.name}{f.aws && <span className="aws-tag">{f.aws}</span>}</h3>
              <p>{f.what}</p>
              <p className="why-it">{f.why}</p>
            </article>
          ))}
        </div>
      </section>

      <section>
        <h2>The AI, run by Claude</h2>
        <p>Amazon Bedrock is wired in but waiting on a quota increase. So the two AI steps were run by Claude on the same inputs, and their real outputs are shown here and in the room:</p>
        <ClaudeRuns />
      </section>

      <section>
        <h2>Architecture</h2>
        <div className="arch" role="img" aria-label="Architecture: the browser calls an Amplify Gen 3 app; it reads GitHub and status pages, stores state in Postgres, and drives CloudWatch, SNS, Step Functions, EventBridge Scheduler, Cognito and Slack.">
          <div className="arch-row">
            <div className="box">Browser<br /><small>React room, polls every 3 s</small></div>
            <div className="arrow">→</div>
            <div className="box main">AWS Amplify Gen 3<br /><small>static site + Node API (Hono)</small></div>
            <div className="arrow">→</div>
            <div className="box">Amplify Postgres<br /><small>row-level security, server-only</small></div>
          </div>
          <div className="arch-row">
            <div className="box">GitHub API<br /><small>tests, commits, CODEOWNERS, runbook, Dependabot</small></div>
            <div className="box">Status pages<br /><small>GitHub, Slack</small></div>
            <div className="box">Amazon Cognito<br /><small>judge sign-in</small></div>
            <div className="box">Amazon Bedrock<br /><small>briefing + fix agent (pending quota)</small></div>
          </div>
          <div className="arch-flow">
            <strong>Drill path:</strong> practice copy fails → <span>CloudWatch metric</span> → <span>CloudWatch alarm</span> → <span>SNS</span> →
            <span>Step Functions</span> → SNS → app → <span>Slack page</span> → "I'm on it" → task token → Step Functions succeeds → report saved
          </div>
          <div className="arch-flow">
            <strong>Weekly:</strong> <span>EventBridge Scheduler</span> → Step Functions → SNS start + ticks every 10 s → the same drill path
          </div>
        </div>
        <p className="rule-note">Each AWS piece is optional in the code: if it is missing or fails, the app falls back to doing that step itself and says so in the drill.
          The app runs with a least-privilege IAM role scoped to its own topics, alarm and workflows. All of it fits the AWS free tier.</p>
      </section>

      <section>
        <h2>What is stored</h2>
        <table className="stored">
          <thead><tr><th>Table</th><th>What it holds</th></tr></thead>
          <tbody>{STORED.map((s) => <tr key={s.table}><td><code>{s.table}</code></td><td>{s.holds}</td></tr>)}</tbody>
        </table>
        <p className="rule-note">No personal data beyond Slack usernames on "I'm on it" taps. Secrets (GitHub read token, Slack signing secret) live in Amplify's secret store, never in the database or code.</p>
      </section>
    </div>
  );
}
