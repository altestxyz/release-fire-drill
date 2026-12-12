// A printable page for one finished drill, served from the app's database.
import type { DrillReportRow } from './store';
import { drillLabel } from '../src/engine/drillLabel';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));

interface Stored {
  drill: { id: string; scheduled?: boolean; startedAt: string; finishedAt?: string; alarmMuted: boolean; alarmSource?: string; pageVia?: string; errors: unknown[] };
  links: { id: string; title: string; status: string; detail: string; atSeconds?: number }[];
  report: { verdict: string; firstBreak: string | null; timeToAlarm?: number; summary: string };
}

const MARK: Record<string, string> = { ok: '✓', broken: '✗', not_reached: '–', waiting: '…', running: '…' };

export function reportHtml(row: DrillReportRow): string {
  const r = row.report as Stored;
  // Older reports named the Slack user; show only the role.
  const scrub = (t: string) => t.replace(/^\S+ answered the Slack page/, 'On-call answered the Slack page');
  const rows = r.links.map((l) => `<tr class="${esc(l.status)}"><td>${MARK[l.status] ?? ''}</td><td>${esc(l.title)}</td><td>${l.atSeconds !== undefined ? `${l.atSeconds} s` : ''}</td><td>${esc(scrub(l.detail))}</td></tr>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(drillLabel(row.id, r.drill.scheduled))}: ${esc(row.verdict)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;color:#1d1d1f}h1{font-size:1.4rem}
.v{display:inline-block;padding:.1rem .6rem;border-radius:4px;color:#fff;background:${row.verdict === 'GO' ? '#1a7f37' : '#b42318'}}
table{border-collapse:collapse;width:100%;margin-top:1rem}td{border-top:1px solid #ddd;padding:.4rem;vertical-align:top}
tr.broken td,tr.not_reached td{color:#b42318}.meta{color:#555}</style></head><body>
<h1>${esc(drillLabel(row.id, r.drill.scheduled))} <span class="v">${esc(row.verdict)}</span></h1>
<p class="meta">Checkout 4.2 (refunds) · drill ${esc(row.id)} · started ${esc(r.drill.startedAt)} · finished ${esc(row.finishedAt)}<br>
${r.drill.scheduled ? 'Scheduled drill · ' : ''}Fault: refunds failing${r.drill.alarmMuted ? ', with the refunds alarm muted' : ''} · alarm: ${esc(r.drill.alarmSource === 'cloudwatch' ? 'CloudWatch' : 'built-in rule')}${r.drill.pageVia ? ` · page sent ${r.drill.pageVia === 'step-functions' ? 'by Step Functions' : 'directly'}` : ''}</p>
<p><strong>${esc(r.report.summary)}</strong></p>
<table>${rows}</table>
<p class="meta">This was a drill on a practice copy, not a real incident.</p>
</body></html>`;
}
