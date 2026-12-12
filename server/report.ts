// A printable page for one finished drill, served from the app's database.
import type { DrillReportRow } from './store';
import { drillLabel } from '../src/engine/drillLabel';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));

interface Stored {
  drill: { id: string; scheduled?: boolean; startedAt: string; finishedAt?: string; alarmMuted: boolean; alarmSource?: string; pageVia?: string; errors: unknown[] };
  links: { id: string; title: string; status: string; detail: string; atSeconds?: number }[];
  report: { verdict: string; firstBreak: string | null; timeToAlarm?: number; summary: string };
}

const pt = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }) + ' PT';
};

const MARK: Record<string, string> = { ok: '✓', broken: '✗', not_reached: '–', waiting: '…', running: '…' };

export function reportHtml(row: DrillReportRow): string {
  const r = row.report as Stored;
  // Older reports named the Slack user; show only the role.
  const scrub = (t: string) => t.replace(/^\S+ answered the Slack page/, 'On-call answered the Slack page');
  const rows = r.links.map((l) => `<tr class="${esc(l.status)}"><td>${MARK[l.status] ?? ''}</td><td>${esc(l.title)}</td><td>${l.atSeconds !== undefined ? `${l.atSeconds}&nbsp;s` : ''}</td><td>${esc(scrub(l.detail))}</td></tr>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(drillLabel(row.id, r.drill.scheduled))}: ${esc(row.verdict)}</title>
<style>:root{color-scheme:dark}body{font:15px/1.55 Inter,system-ui,sans-serif;max-width:780px;margin:2rem auto;padding:0 1rem;color:#e8ecf3;background:#0b0f16}h1{font-size:1.4rem}
.v{display:inline-block;padding:.1rem .6rem;border-radius:6px;font-size:1rem;vertical-align:middle;border:1px solid;${row.verdict === 'GO' ? 'color:#5fd39a;background:#10261d;border-color:rgba(95,211,154,.4)' : 'color:#ff8f85;background:#2e1719;border-color:rgba(255,143,133,.4)'}}
table{border-collapse:collapse;width:100%;margin-top:1rem;background:#121822;border:1px solid #242c3b;border-radius:10px;overflow:hidden}td{border-top:1px solid #242c3b;padding:.5rem .6rem;vertical-align:top;color:#b6c0d0}
tr.ok td:first-child{color:#5fd39a}tr.broken td,tr.not_reached td{color:#ff8f85}.meta{color:#8e9ab0}a{color:#8ab4ff}td:nth-child(3){white-space:nowrap}
@media print{:root{color-scheme:light}body{color:#111;background:#fff;margin:0 auto}table{background:#fff;border-color:#ccc}td{color:#222;border-color:#ccc}
tr.ok td:first-child{color:#0a7a45}tr.broken td,tr.not_reached td{color:#b42318}.meta{color:#555}a{color:#1a4fd1}.v{background:#fff!important;color:#111!important;border-color:#111!important}}</style></head><body>
<h1>${esc(drillLabel(row.id, r.drill.scheduled))} <span class="v">${esc(row.verdict)}</span></h1>
<p class="meta">Checkout 4.2 (refunds) · drill ${esc(row.id)} · started ${esc(pt(r.drill.startedAt))} · finished ${esc(pt(row.finishedAt))}<br>
Fault: refunds failing${r.drill.alarmMuted ? ', with the refunds alarm muted' : ''} · alarm: ${esc(r.drill.alarmSource === 'cloudwatch' ? 'CloudWatch' : 'built-in rule')}${r.drill.pageVia ? ` · page sent ${r.drill.pageVia === 'step-functions' ? 'by Step Functions' : 'directly'}` : ''}</p>
<p><strong>${esc(r.report.summary)}</strong></p>
<table>${rows}</table>
<p class="meta">This was a drill on a practice copy, not a real incident.</p>
</body></html>`;
}
