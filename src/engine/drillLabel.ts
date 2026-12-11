/** One name for a drill everywhere (Slack, the room, reports): when it started, in Pacific time. */
export function drillStartMs(id: string): number | null {
  const m = /^drill-([0-9a-z]+)$/.exec(id);
  if (!m) return null;
  const ms = parseInt(m[1], 36);
  return Number.isFinite(ms) ? ms : null;
}

export function drillLabel(id: string, scheduled = false): string {
  const ms = drillStartMs(id);
  if (ms === null) return id;
  const when = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
  return `${scheduled ? 'Scheduled drill' : 'Drill'} of ${when} PT`;
}
