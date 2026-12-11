// Posts the end of a build log to the repo's "Build logs" issue, so the
// coding agent can read Amplify build results without AWS access.
// Usage: node scripts/report-build.mjs <phase> <exit-code> <log-file>
// Needs BUILD_LOG_TOKEN (fine-grained GitHub token, Issues read/write on this repo only).
import { readFileSync } from 'node:fs';

const [phase, code, file] = process.argv.slice(2);
const token = process.env.BUILD_LOG_TOKEN;
if (!token) { console.log('BUILD_LOG_TOKEN not set; skipping log report'); process.exit(0); }

const repo = 'altestxyz/release-fire-drill';
const api = `https://api.github.com/repos/${repo}`;
const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'content-type': 'application/json' };

// Never post anything that looks like a credential.
const scrub = (s) => s
  .replace(/(AKIA|ASIA)[A-Z0-9]{16}/g, '[redacted-key]')
  .replace(/(secret|token|password|session)[^\n]{0,8}[=:]\s*\S+/gi, '$1=[redacted]')
  .replace(/gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/g, '[redacted-token]');

let log = '';
try { log = readFileSync(file, 'utf8'); } catch { log = '(no log file)'; }
const tail = scrub(log.split('\n').slice(-150).join('\n')).slice(-60000);

const issues = await (await fetch(`${api}/issues?state=open&labels=build-log&per_page=1`, { headers })).json();
let number = Array.isArray(issues) && issues[0]?.number;
if (!number) {
  const created = await (await fetch(`${api}/issues`, { method: 'POST', headers, body: JSON.stringify({ title: 'Build logs', body: 'Amplify build results, posted by scripts/report-build.mjs.', labels: ['build-log'] }) })).json();
  number = created.number;
}
const status = code === '0' ? 'passed' : `FAILED (exit ${code})`;
const body = `**${phase} ${status}** · branch \`${process.env.AWS_BRANCH ?? '?'}\` · commit \`${(process.env.AWS_COMMIT_ID ?? '').slice(0, 7)}\` · job ${process.env.AWS_JOB_ID ?? '?'}\n\n\`\`\`\n${tail}\n\`\`\``;
const r = await fetch(`${api}/issues/${number}/comments`, { method: 'POST', headers, body: JSON.stringify({ body }) });
console.log(`log report: ${r.status}`);
