import { describe, expect, it } from 'vitest';
import { collectGitHub, recentReleaseSignal, rollbackSignal, e2eSignal, lateChangesSignal, matches, oneWaySignal, ownersSignal, runbookSignal, securitySignal, type Commit, type WorkflowRun } from './github';

const run = (sha: string, conclusion: string | null, at: string, status = 'completed'): WorkflowRun =>
  ({ head_sha: sha, conclusion, status, html_url: `https://gh/run/${sha}`, created_at: at, name: 'End-to-end tests' });
const commit = (sha: string, at: string, msg = `commit ${sha}`): Commit =>
  ({ sha, html_url: `https://gh/c/${sha}`, commit: { message: msg, committer: { date: at } } });

describe('end-to-end tests', () => {
  it('green only when the run passed on the exact head commit', () => {
    expect(e2eSignal('h', [run('h', 'success', '2027-01-15T10:00:00Z')]).colour).toBe('green');
  });
  it('red when the last pass was on older code: the "stale test" finding', () => {
    const s = e2eSignal('h', [run('old', 'success', '2027-01-14T10:00:00Z')]);
    expect(s.colour).toBe('red');
    expect(s.detail).toMatch(/older commit/);
  });
  it('grey while a run is still going', () => {
    expect(e2eSignal('h', [run('h', null, '2027-01-15T10:00:00Z', 'in_progress')]).colour).toBe('grey');
  });
});

describe('late changes', () => {
  it('counts commits newer than the last passing run', () => {
    const commits = [commit('c3', '2027-01-15T12:00:00Z'), commit('c2', '2027-01-15T11:00:00Z'), commit('c1', '2027-01-15T10:00:00Z'), commit('old', '2027-01-14T10:00:00Z')];
    const s = lateChangesSignal(commits, [run('old', 'success', '2027-01-14T10:05:00Z')]);
    expect(s.colour).toBe('amber');
    expect(s.detail).toBe('3 commits merged after the last full test run.');
  });
});

describe('CODEOWNERS', () => {
  it('matches folders, files and extensions', () => {
    expect(matches('/migrations/', 'migrations/0007.sql')).toBe(true);
    expect(matches('/src/shop.js', 'src/shop.js')).toBe(true);
    expect(matches('*.md', 'runbooks/checkout.md')).toBe(true);
    expect(matches('/src/shop.js', 'src/server.js')).toBe(false);
  });
  it('flags files with no owner', () => {
    const s = ownersSignal('/src/ @dana\n', ['src/a.js', 'web/b.js'], 'u');
    expect(s.colour).toBe('amber');
    expect(s.detail).toMatch(/web\/b.js/);
  });
});

describe('runbook', () => {
  const now = new Date('2027-01-15T23:40:00Z');
  it('amber when it never mentions the feature', () => {
    const s = runbookSignal({ path: 'runbooks/checkout.md', content: '# Checkout\nRoll back...', lastEdited: '2027-01-01T00:00:00Z', feature: 'refunds', now, url: 'u' });
    expect(s.colour).toBe('amber');
    expect(s.detail).toMatch(/never mentions refunds/);
  });
  it('green when recent and it covers the feature', () => {
    expect(runbookSignal({ path: 'r.md', content: '## Refund errors', lastEdited: '2027-01-10T00:00:00Z', feature: 'refunds', now, url: 'u' }).colour).toBe('green');
  });
});

describe('change safety', () => {
  it('a migration with no down file is a one-way change', () => {
    expect(oneWaySignal([{ filename: 'migrations/0008_x.up.sql' }]).colour).toBe('red');
    expect(oneWaySignal([{ filename: 'migrations/0008_x.up.sql' }, { filename: 'migrations/0008_x.down.sql' }]).colour).toBe('green');
  });
  it('high or critical Dependabot alerts are red; unreadable is grey', () => {
    expect(securitySignal([{ state: 'open', security_advisory: { severity: 'critical', summary: 'RCE in x' }, html_url: 'u' }], 'u').colour).toBe('red');
    expect(securitySignal(null, 'u').colour).toBe('grey');
  });
});

describe('collectGitHub', () => {
  it('a rate-limited file read turns that signal grey, not red', async () => {
    const fake = async (url: string) => {
      const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b, text: async () => String(b) });
      if (url.includes('/contents/')) return { ok: false, status: 403, json: async () => ({}), text: async () => '' };
      if (url.includes('/actions/runs')) return ok({ workflow_runs: [] });
      if (url.includes('/compare/')) return ok({ files: [], commits: [] });
      return ok([]);
    };
    const s = await collectGitHub({ repo: 'o/r', baseRef: 'a', headRef: 'b', feature: 'refunds', runbookPath: 'r.md', fetch: fake });
    expect(s.find((x) => x.id === 'owners-named')?.colour).toBe('grey');
    expect(s.find((x) => x.id === 'runbook')?.colour).toBe('grey');
  });

  it('maps recorded responses into 9 signals and sends the token', async () => {
    const seen: string[] = [];
    const respond = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 404, json: async () => body, text: async () => String(body) });
    const fake = async (url: string, init?: { headers?: Record<string, string> }) => {
      seen.push(init?.headers?.authorization ?? '');
      if (url.includes('/compare/')) return respond({ files: [{ filename: 'src/shop.js', changes: 40 }], commits: [] });
      if (url.includes('/actions/runs')) return respond({ workflow_runs: [run('old', 'success', '2027-01-14T10:00:00Z')] });
      if (url.includes('/commits?path=')) return respond([commit('rb', '2025-11-01T00:00:00Z')]);
      if (url.includes('/commits?')) return respond([commit('head', '2027-01-15T12:00:00Z'), commit('old', '2027-01-14T09:00:00Z')]);
      if (url.includes('CODEOWNERS')) return respond('/src/ @dana');
      if (url.includes('runbooks')) return respond('# Checkout runbook');
      if (url.includes('dependabot')) return respond([]);
      return respond(null, false);
    };
    const s = await collectGitHub({ repo: 'o/r', baseRef: 'v4.1.0', headRef: 'main', feature: 'refunds', runbookPath: 'runbooks/checkout.md', token: 't', now: new Date('2027-01-15T23:40:00Z'), fetch: fake });
    expect(s.map((x) => [x.id, x.colour])).toEqual([
      ['e2e', 'red'], ['late-changes', 'amber'], ['owners-named', 'green'], ['runbook', 'amber'],
      ['security', 'green'], ['size', 'green'], ['one-way', 'green'], ['rollback', 'amber'], ['recent-release', 'amber'],
    ]);
    expect(seen.every((h) => h === 'Bearer t')).toBe(true);
  });
});

describe('rollback and recent release', () => {
  it('rollback needs a roll-back section and a down file per migration', () => {
    const rb = '# Checkout\n## Roll back\nRedeploy.';
    expect(rollbackSignal(rb, [{ filename: 'migrations/7.up.sql' }, { filename: 'migrations/7.down.sql' }], 'u').colour).toBe('green');
    expect(rollbackSignal(rb, [{ filename: 'migrations/7.up.sql' }], 'u').colour).toBe('red');
    expect(rollbackSignal('# Checkout', [], 'u').colour).toBe('amber');
  });
  it('a release in the last 48 hours is amber', () => {
    const now = new Date('2027-01-15T23:40:00Z');
    expect(recentReleaseSignal('2027-01-15T10:00:00Z', 'stable-4.1', now, 'u').colour).toBe('amber');
    expect(recentReleaseSignal('2027-01-09T10:00:00Z', 'stable-4.1', now, 'u').detail).toMatch(/7 days ago/);
  });
});
