// Outside services the release depends on, read from their public status pages
// (Atlassian Statuspage JSON: GitHub and Slack both publish one).
import type { Signal } from '../engine/types';

type Fetch = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

export const STATUS_PAGES = [
  { name: 'GitHub', api: 'https://www.githubstatus.com/api/v2/status.json', page: 'https://www.githubstatus.com/' },
  { name: 'Slack', api: 'https://slack-status.com/api/v2.0.0/current', page: 'https://slack-status.com/' },
];

interface Reading { name: string; page: string; level: 'ok' | 'minor' | 'major' | 'unknown'; text: string }

export function readStatuspage(name: string, page: string, body: unknown): Reading {
  const b = body as { status?: { indicator?: string; description?: string }; status_text?: string; active_incidents?: { title?: string; type?: string }[] };
  if (b?.status?.indicator) {
    const i = b.status.indicator;
    return { name, page, level: i === 'none' ? 'ok' : i === 'minor' || i === 'maintenance' ? 'minor' : 'major', text: b.status.description ?? i };
  }
  if (typeof b?.status === 'string' || b?.active_incidents) { // Slack's own format
    // Slack lists notices and maintenance as "active" too; only incidents and outages count.
    const real = (b.active_incidents ?? []).filter((i) => i.type === 'incident' || i.type === 'outage');
    if (!real.length) return { name, page, level: 'ok', text: 'All systems operational' };
    return { name, page, level: real.some((i) => i.type === 'outage') ? 'major' : 'minor', text: real[0].title ?? 'Incident in progress' };
  }
  return { name, page, level: 'unknown', text: 'Unrecognised status format' };
}

export function statusSignal(readings: Reading[]): Signal {
  const base = { id: 'status-pages', group: 'health' as const, title: 'Outside services', stopTheLine: false, source: 'real' as const };
  const receipts = readings.map((r) => ({ label: `${r.name} status`, url: r.page }));
  const major = readings.filter((r) => r.level === 'major');
  const minor = readings.filter((r) => r.level === 'minor');
  const unknown = readings.filter((r) => r.level === 'unknown');
  if (major.length) return { ...base, colour: 'red', detail: major.map((r) => `${r.name}: ${r.text}`).join('; ') + '.', receipts };
  if (minor.length) return { ...base, colour: 'amber', detail: minor.map((r) => `${r.name}: ${r.text}`).join('; ') + '.', receipts };
  if (unknown.length === readings.length) return { ...base, colour: 'grey', detail: 'Could not read the status pages just now.', receipts };
  return { ...base, colour: 'green', detail: `${readings.filter((r) => r.level === 'ok').map((r) => r.name).join(' and ')} report no problems.`, receipts };
}

export async function collectStatus(f: Fetch = globalThis.fetch as unknown as Fetch): Promise<Signal> {
  const readings = await Promise.all(STATUS_PAGES.map(async (p) => {
    try {
      const r = await f(p.api);
      return r.ok ? readStatuspage(p.name, p.page, await r.json()) : { name: p.name, page: p.page, level: 'unknown' as const, text: 'unreachable' };
    } catch {
      return { name: p.name, page: p.page, level: 'unknown' as const, text: 'unreachable' };
    }
  }));
  return statusSignal(readings);
}
