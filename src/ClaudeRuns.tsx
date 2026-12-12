import { CLAUDE_RUNS as R } from './claudeRunsData';

/** Shows the Claude-made briefing and fix, clearly labelled, until Bedrock runs them live. */
export function ClaudeRuns({ compact = false }: { compact?: boolean }) {
  return (
    <div className="claude-runs">
      <p className="rule-note"><strong>AI runs by {R.model}</strong> (made during development; Amazon Bedrock will run these live once its quota is approved).</p>
      <div className="claude-run">
        {!compact && <h3>Briefing</h3>}
        <p>{R.briefing.text}</p>
        <p className="rule-note">Saved example from Dec 11, 2026 (Pacific), written with the app's own prompt from the room's real GitHub signals and the demo's starting roll call, in which Sam has not yet said "I'm in". The citation check kept {R.briefing.kept} of {R.briefing.kept + R.briefing.dropped} sentences.</p>
      </div>
      {!compact && (
        <div className="claude-run">
          <h3>Fix agent, after the drill broke at "{R.fix.breaksAt}"</h3>
          <p>{R.fix.summary}</p>
          <p className="rule-note">{R.fix.tests} · <a href={R.fix.prUrl} target="_blank" rel="noreferrer">pull request #1</a>, reviewed and merged by a human</p>
        </div>
      )}
    </div>
  );
}
