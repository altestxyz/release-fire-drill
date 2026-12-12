// Real outputs from Claude, made during development while the Bedrock quota is pending.
// The briefing answered the app's own prompt (briefingPrompt) on the live signals and
// passed the same citation check the server applies. The fix is a real pull request whose tests ran.
export const CLAUDE_RUNS = {
  model: 'Claude Opus 5.5',
  briefing: {
    at: '2026-12-12',
    verdict: 'HOLD',
    text: 'The one hard stop is Sam from payments, who has not said "I\'m in" [owners-in]. Payments is shipping 7.1 at 4:00 pm today and stays under watch until Tuesday, so the two releases would overlap [clashes]. Monday is a holiday and Ravi, who owns the orders database, is off until Tuesday [people-away]. Priya would hold the pager in her first on-call week [on-call].',
    kept: 4,
    dropped: 0,
  },
  fix: {
    at: '2026-12-11',
    breaksAt: 'Runbook covers it',
    prUrl: 'https://github.com/altestxyz/fire-drill-demo-shop/pull/1',
    summary: 'Adds a REFUNDS_ENABLED pause switch (clear 503, checkout unaffected), a "Refunds are failing" runbook section, and owners for package.json and tests.',
    tests: '8 of 8 tests pass (2 new), CI green, merged into release-4.2',
  },
};
