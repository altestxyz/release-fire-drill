// Turn GitHub API responses into readiness signals.
// The mapping functions are pure so they can be tested with recorded responses;
// `collectGitHub` does the fetching and runs in a backend function.

import type { Signal } from '../engine/types';

export interface WorkflowRun { head_sha: string; conclusion: string | null; status: string; html_url: string; created_at: string; name: string }
export interface Commit { sha: string; html_url: string; commit: { message: string; committer: { date: string } } }
export interface DependabotAlert { state: string; security_advisory: { severity: string; summary: string }; html_url: string }

const base = { stopTheLine: false, source: 'real' as const };

/** End-to-end tests count only if they passed on the exact commit being shipped. */
export function e2eSignal(headSha: string, runs: WorkflowRun[]): Signal {
  const s = { ...base, id: 'e2e', group: 'evidence' as const, title: 'End-to-end tests', stopTheLine: true };
  const done = runs.filter((r) => r.status === 'completed').sort((a, b) => b.created_at.localeCompare(a.created_at));
  const onHead = done.find((r) => r.head_sha === headSha);
  if (onHead?.conclusion === 'success') {
    return { ...s, colour: 'green', detail: 'Passed on this exact commit.', receipts: [{ label: onHead.name, url: onHead.html_url }] };
  }
  if (onHead) {
    return { ...s, colour: 'red', detail: `Failed on this commit (${onHead.conclusion}).`, receipts: [{ label: onHead.name, url: onHead.html_url }] };
  }
  const lastGood = done.find((r) => r.conclusion === 'success');
  if (lastGood) {
    return { ...s, colour: 'red', detail: `Passed, but on an older commit (${lastGood.head_sha.slice(0, 7)}), not the one being shipped.`, receipts: [{ label: 'Last passing run', url: lastGood.html_url }] };
  }
  if (runs.some((r) => r.status !== 'completed')) {
    return { ...s, colour: 'grey', detail: 'A test run is still going.', receipts: [] };
  }
  return { ...s, colour: 'red', detail: 'No end-to-end run found for this release.', receipts: [] };
}

/** Commits merged after the last passing full test run. */
export function lateChangesSignal(commits: Commit[], runs: WorkflowRun[]): Signal {
  const s = { ...base, id: 'late-changes', group: 'evidence' as const, title: 'Late changes' };
  const lastGood = runs.filter((r) => r.conclusion === 'success').sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  if (!lastGood) return { ...s, colour: 'grey', detail: 'No passing run to compare against.', receipts: [] };
  const idx = commits.findIndex((c) => c.sha === lastGood.head_sha); // commits are newest first
  const late = idx === -1 ? commits.filter((c) => c.commit.committer.date > lastGood.created_at) : commits.slice(0, idx);
  if (late.length === 0) return { ...s, colour: 'green', detail: 'No commits since the last full test run.', receipts: [{ label: 'Last run', url: lastGood.html_url }] };
  return {
    ...s, colour: 'amber',
    detail: `${late.length} commit${late.length > 1 ? 's' : ''} merged after the last full test run.`,
    receipts: late.slice(0, 5).map((c) => ({ label: c.commit.message.split('\n')[0].slice(0, 60), url: c.html_url })),
  };
}

/** Every changed file has an owner in CODEOWNERS (last matching rule wins, as on GitHub). */
export function ownersSignal(codeowners: string | null, changedFiles: string[], fileUrl: string): Signal {
  const s = { ...base, id: 'owners-named', group: 'people' as const, title: 'Owners named' };
  if (codeowners === null) return { ...s, colour: 'red', detail: 'There is no CODEOWNERS file.', receipts: [] };
  const rules = codeowners.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => { const [pattern, ...owners] = l.split(/\s+/); return { pattern, owners }; });
  const unowned = changedFiles.filter((f) => {
    const match = [...rules].reverse().find((r) => matches(r.pattern, f));
    return !match || match.owners.length === 0;
  });
  if (unowned.length === 0) return { ...s, colour: 'green', detail: `All ${changedFiles.length} changed files have an owner.`, receipts: [{ label: 'CODEOWNERS', url: fileUrl }] };
  return { ...s, colour: 'amber', detail: `No owner for: ${unowned.slice(0, 3).join(', ')}${unowned.length > 3 ? ' and more' : ''}.`, receipts: [{ label: 'CODEOWNERS', url: fileUrl }] };
}

/** A small subset of CODEOWNERS patterns: "*", "/dir/", "/file", "*.ext". */
export function matches(pattern: string, file: string): boolean {
  const f = file.replace(/^\//, '');
  if (pattern === '*') return true;
  if (pattern.startsWith('*.')) return f.endsWith(pattern.slice(1));
  const p = pattern.replace(/^\//, '');
  if (p.endsWith('/')) return f.startsWith(p);
  return f === p || f.startsWith(`${p}/`);
}

/** A runbook exists, was edited recently, and mentions the feature being shipped. */
export function runbookSignal(opts: { path: string; content: string | null; lastEdited: string | null; feature: string; now: Date; url: string; maxAgeDays?: number }): Signal {
  const s = { ...base, id: 'runbook', group: 'people' as const, title: 'Runbook exists and is current' };
  const maxAge = opts.maxAgeDays ?? 180;
  if (opts.content === null) return { ...s, colour: 'red', detail: `${opts.path} does not exist.`, receipts: [] };
  const receipts = [{ label: opts.path, url: opts.url }];
  const ageDays = opts.lastEdited ? Math.floor((opts.now.getTime() - new Date(opts.lastEdited).getTime()) / 86_400_000) : null;
  const mentions = new RegExp(`\\b${opts.feature.replace(/s$/, '')}`, 'i').test(opts.content);
  const problems: string[] = [];
  if (ageDays !== null && ageDays > maxAge) problems.push(`was last edited ${ageDays} days ago`);
  if (!mentions) problems.push(`never mentions ${opts.feature}`);
  if (problems.length === 0) return { ...s, colour: 'green', detail: `${opts.path} covers ${opts.feature}.`, receipts };
  return { ...s, colour: 'amber', detail: `${opts.path} ${problems.join(' and ')}.`, receipts };
}

export function securitySignal(alerts: DependabotAlert[] | null, alertsUrl: string): Signal {
  const s = { ...base, id: 'security', group: 'change' as const, title: 'Known security holes' };
  if (alerts === null) return { ...s, colour: 'grey', detail: 'Could not read Dependabot alerts.', receipts: [] };
  const open = alerts.filter((a) => a.state === 'open');
  const critical = open.filter((a) => ['critical', 'high'].includes(a.security_advisory.severity));
  if (critical.length) return { ...s, colour: 'red', detail: `${critical.length} open high or critical alert${critical.length > 1 ? 's' : ''}: ${critical[0].security_advisory.summary}.`, receipts: critical.slice(0, 3).map((a) => ({ label: a.security_advisory.summary.slice(0, 50), url: a.html_url })) };
  if (open.length) return { ...s, colour: 'amber', detail: `${open.length} open lower-severity alert${open.length > 1 ? 's' : ''}.`, receipts: [{ label: 'Dependabot', url: alertsUrl }] };
  return { ...s, colour: 'green', detail: 'No open Dependabot alerts.', receipts: [{ label: 'Dependabot', url: alertsUrl }] };
}

export function sizeSignal(files: { filename: string; changes: number }[], compareUrl: string): Signal {
  const s = { ...base, id: 'size', group: 'change' as const, title: 'Size and spread' };
  const areas = new Set(files.map((f) => f.filename.split('/')[0]));
  const lines = files.reduce((n, f) => n + f.changes, 0);
  const colour = files.length > 40 || areas.size > 5 ? 'amber' : 'green';
  return { ...s, colour, detail: `${files.length} files and ${lines} lines in ${areas.size} area${areas.size > 1 ? 's' : ''}.`, receipts: [{ label: 'Diff', url: compareUrl }] };
}

export function oneWaySignal(files: { filename: string }[]): Signal {
  const s = { ...base, id: 'one-way', group: 'change' as const, title: 'One-way changes' };
  const ups = files.filter((f) => /migrations\/.+\.up\.sql$/.test(f.filename));
  const missingDown = ups.filter((u) => !files.some((f) => f.filename === u.filename.replace('.up.sql', '.down.sql')));
  if (ups.length === 0) return { ...s, colour: 'green', detail: 'No database migrations in this release.', receipts: [] };
  if (missingDown.length) return { ...s, colour: 'red', detail: `${missingDown[0].filename} has no matching down migration, so a rollback cannot undo it.`, receipts: [] };
  return { ...s, colour: 'green', detail: `${ups.length} migration${ups.length > 1 ? 's' : ''}, each with a way back.`, receipts: [] };
}

/** Rollback is ready when the runbook has a roll-back section and every migration in the release has a matching down file. */
export function rollbackSignal(runbook: string | null, files: { filename: string }[], runbookUrl: string): Signal {
  const s = { ...base, id: 'rollback', group: 'change' as const, title: 'Rollback ready' };
  const hasSection = runbook !== null && /^#+\s*roll\s*-?back/im.test(runbook);
  const ups = files.filter((f) => /migrations\/.+\.up\.sql$/.test(f.filename));
  const missingDown = ups.filter((u) => !files.some((f) => f.filename === u.filename.replace('.up.sql', '.down.sql')));
  if (!hasSection) return { ...s, colour: 'amber', detail: 'The runbook has no roll-back section.', receipts: [{ label: 'Runbook', url: runbookUrl }] };
  if (missingDown.length) return { ...s, colour: 'red', detail: `${missingDown[0].filename} cannot be undone by a rollback.`, receipts: [{ label: 'Runbook', url: runbookUrl }] };
  return { ...s, colour: 'green', detail: `The runbook has roll-back steps${ups.length ? ` and all ${ups.length} migration${ups.length > 1 ? 's have' : ' has'} a down file` : ''}.`, receipts: [{ label: 'Roll back steps', url: `${runbookUrl}#roll-back` }] };
}

/** Another release went out recently if the previous release branch moved in the last 48 hours. */
export function recentReleaseSignal(lastReleaseAt: string | null, baseRef: string, now: Date, url: string): Signal {
  const s = { ...base, id: 'recent-release', group: 'timing' as const, title: 'Recent major release' };
  if (!lastReleaseAt) return { ...s, colour: 'grey', detail: `Could not read when ${baseRef} last shipped.`, receipts: [] };
  const hours = Math.round((now.getTime() - new Date(lastReleaseAt).getTime()) / 3_600_000);
  const when = hours < 48 ? `${hours} hours ago` : `${Math.round(hours / 24)} days ago`;
  return hours < 48
    ? { ...s, ageHours: hours, timeDependent: true, colour: 'amber', detail: `The previous release (${baseRef}) shipped ${when} and may still be under watch.`, receipts: [{ label: baseRef, url }] }
    : { ...s, colour: 'green', detail: `The previous release (${baseRef}) shipped ${when}.`, receipts: [{ label: baseRef, url }] };
}

const FAILED = Symbol('failed');

type Fetch = (url: string, init?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>;

/** Fetch and map all GitHub signals for one release (base tag .. head branch). Runs server-side with a read-only token. */
export async function collectGitHub(opts: { repo: string; baseRef: string; headRef: string; feature: string; runbookPath: string; token?: string; now?: Date; fetch?: Fetch }): Promise<Signal[]> {
  const f: Fetch = opts.fetch ?? (globalThis.fetch as unknown as Fetch);
  const api = `https://api.github.com/repos/${opts.repo}`;
  const web = `https://github.com/${opts.repo}`;
  const headers: Record<string, string> = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  const get = async <T>(path: string): Promise<T | null> => {
    const r = await f(`${api}${path}`, { headers });
    return r.ok ? ((await r.json()) as T) : null;
  };
  /** File text; null if the file does not exist; FAILED if GitHub could not be read (rate limit, outage). */
  const raw = async (path: string): Promise<string | null | typeof FAILED> => {
    const r = await f(`${api}/contents/${path}?ref=${opts.headRef}`, { headers: { ...headers, accept: 'application/vnd.github.raw' } });
    if (r.ok) return r.text();
    return r.status === 404 ? null : FAILED;
  };
  const unreadable = (id: string, group: Signal['group'], title: string): Signal =>
    ({ id, group, title, colour: 'grey', stopTheLine: false, source: 'real', detail: 'Could not read GitHub just now.', receipts: [] });

  const [compare, runs, commits, codeowners, runbook, runbookCommits, alerts, baseCommits] = await Promise.all([
    get<{ files: { filename: string; changes: number }[]; commits: Commit[] }>(`/compare/${opts.baseRef}...${opts.headRef}`),
    get<{ workflow_runs: WorkflowRun[] }>(`/actions/runs?branch=${opts.headRef}&per_page=20`),
    get<Commit[]>(`/commits?sha=${opts.headRef}&per_page=30`),
    raw('.github/CODEOWNERS'),
    raw(opts.runbookPath),
    get<Commit[]>(`/commits?path=${opts.runbookPath}&sha=${opts.headRef}&per_page=1`),
    get<DependabotAlert[]>('/dependabot/alerts?state=open&per_page=50'),
    get<Commit[]>(`/commits?sha=${opts.baseRef}&per_page=1`),
  ]);
  const headSha = commits?.[0]?.sha ?? '';
  const files = compare?.files ?? [];
  const runList = runs?.workflow_runs ?? [];
  return [
    e2eSignal(headSha, runList),
    lateChangesSignal(commits ?? [], runList),
    codeowners === FAILED ? unreadable('owners-named', 'people', 'Owners named')
      : ownersSignal(codeowners, files.map((x) => x.filename), `${web}/blob/${opts.headRef}/.github/CODEOWNERS`),
    runbook === FAILED ? unreadable('runbook', 'people', 'Runbook exists and is current') : runbookSignal({ path: opts.runbookPath, content: runbook, lastEdited: runbookCommits?.[0]?.commit.committer.date ?? null, feature: opts.feature, now: opts.now ?? new Date(), url: `${web}/blob/${opts.headRef}/${opts.runbookPath}` }),
    securitySignal(alerts, `${web}/security/dependabot`),
    sizeSignal(files, `${web}/compare/${opts.baseRef}...${opts.headRef}`),
    oneWaySignal(files),
    runbook === FAILED ? unreadable('rollback', 'change', 'Rollback ready') : rollbackSignal(runbook, files, `${web}/blob/${opts.headRef}/${opts.runbookPath}`),
    recentReleaseSignal(baseCommits?.[0]?.commit.committer.date ?? null, opts.baseRef, opts.now ?? new Date(), `${web}/commits/${opts.baseRef}`),
  ];
}
