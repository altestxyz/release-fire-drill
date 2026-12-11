import { CLAUDE_RUNS as R } from './claudeRuns';

/** Shows the Claude-made briefing and fix, clearly labelled, until Bedrock runs them live. */
export function ClaudeRuns({ compact = false }: { compact?: boolean }) {
  return (
    <div className="claude-runs">
      <p className="rule-note"><strong>AI runs by {R.model}</strong> (made during development; Amazon Bedrock will run these live once its quota is approved).</p>
      <div className="claude-run">
        <h3>Briefing</h3>
        <p>{R.briefing.text}</p>
        <p className="rule-note">Written from the room's real signals with the app's own prompt. The citation check kept {R.briefing.kept} of {R.briefing.kept + R.briefing.dropped} sentences.</p>
      </div>
      {!compact && (
        <div className="claude-run">
          <h3>Fix agent, after the drill broke at "{R.fix.breaksAt}"</h3>
          <p>{R.fix.summary}</p>
          <p className="rule-note">{R.fix.tests} · <a href={R.fix.prUrl} target="_blank" rel="noreferrer">pull request</a> (left unmerged for a human to review)</p>
        </div>
      )}
    </div>
  );
}
