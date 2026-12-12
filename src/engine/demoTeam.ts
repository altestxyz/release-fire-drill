// The seeded demo team that every judge lands in, with no sign-up.
// Scenario clock: Friday 15 Jan 2027, 3:40 pm Pacific. Release 4.2 of the
// checkout service adds refunds. Monday 18 Jan is a US public holiday.

import { dayBeforeHoliday, isRiskyHour, localTime } from './timing';
import type { Signal } from './types';

export const DEMO_TZ = 'America/Los_Angeles';
export const DEMO_NOW = new Date('2027-01-15T23:40:00Z'); // 3:40 pm PT
export const DEMO_HOLIDAYS = ['2027-01-18'];
export const SHOP_REPO = 'https://github.com/altestxyz/fire-drill-demo-shop';

export interface OnCallShift {
  name: string;
  monthsOnRota: number;
  from: string; // ISO
  to: string; // ISO
}

export const ON_CALL: OnCallShift[] = [
  { name: 'Priya (week 1 on call)', monthsOnRota: 0, from: '2027-01-11T17:00:00Z', to: '2027-01-19T17:00:00Z' },
  { name: 'Marcus (3 years on call)', monthsOnRota: 36, from: '2027-01-19T17:00:00Z', to: '2027-01-26T17:00:00Z' },
];

export interface CalendarEvent {
  title: string;
  from: string;
  to: string;
  sharedService: string;
}

export const OTHER_RELEASES: CalendarEvent[] = [
  { title: 'Payments team release 7.1', from: '2027-01-16T00:00:00Z', to: '2027-01-16T02:00:00Z', sharedService: 'payments' },
  { title: 'Payments 7.1 watch period', from: '2027-01-16T02:00:00Z', to: '2027-01-19T18:00:00Z', sharedService: 'payments' },
];

export const OWNERS = [
  { id: 'checkout', name: 'Dana', area: 'checkout service' },
  { id: 'payments', name: 'Sam', area: 'payments service' },
  { id: 'database', name: 'Ravi', area: 'orders database' },
];

/** The signals as they stand at the scenario clock. Real ones are refreshed live in the deployed app. */
export function initialSignals(signedIn: Record<string, boolean> = { checkout: true, payments: false, database: true }): Signal[] {
  const missing = OWNERS.filter((o) => !signedIn[o.id]);
  return [
    { id: 'incidents', group: 'health', title: 'Open serious incidents', colour: 'green', stopTheLine: true, source: 'simulated',
      detail: 'No open Sev-1 or Sev-2 on checkout, payments or the orders database.', receipts: [{ label: 'Incident feed (seeded)' }] },
    { id: 'alarms', group: 'health', title: 'Alarms firing or muted', colour: 'green', stopTheLine: false, source: 'simulated',
      detail: 'All 4 checkout alarms are armed and quiet.', receipts: [{ label: 'CloudWatch alarms' }] },
    { id: 'status-pages', group: 'health', title: 'Outside services', colour: 'green', stopTheLine: false, source: 'real',
      detail: 'AWS and GitHub report no problems.', receipts: [{ label: 'AWS Health', url: 'https://health.aws.amazon.com/health/status' }, { label: 'GitHub status', url: 'https://www.githubstatus.com/' }] },
    { id: 'error-budget', group: 'health', title: 'Error budget left', colour: 'green', stopTheLine: false, source: 'simulated',
      detail: '71% of this month\'s allowed downtime is left.', receipts: [{ label: 'Monitoring (seeded)' }] },
    { id: 'owners-named', group: 'people', title: 'Owners named', colour: 'green', stopTheLine: false, source: 'real',
      detail: 'Every changed folder has an owner in CODEOWNERS.', receipts: [{ label: 'CODEOWNERS', url: `${SHOP_REPO}/blob/release-4.2/.github/CODEOWNERS` }] },
    { id: 'owners-in', group: 'people', title: 'Owners in the room', colour: missing.length ? 'red' : 'green', stopTheLine: true, source: 'real',
      detail: missing.length ? `${missing.map((o) => `${o.name} (${o.area})`).join(', ')} has not said "I'm in".` : 'Every required owner has said "I\'m in".',
      receipts: [{ label: 'Room roll call' }] },
    { id: 'on-call', group: 'people', title: 'On-call cover and experience', colour: 'amber', stopTheLine: true, source: 'simulated', timeDependent: true,
      detail: 'Priya is on call and in her first week.', receipts: [{ label: 'On-call rota (seeded)' }] },
    { id: 'people-away', group: 'people', title: 'People away', colour: 'amber', stopTheLine: false, source: 'simulated', timeDependent: true,
      detail: 'Monday is a public holiday; Ravi (orders database) is off until Tuesday.', receipts: [{ label: 'Public holidays', url: 'https://date.nager.at/PublicHoliday/Country/US/2027' }] },
    { id: 'runbook', group: 'people', title: 'Runbook exists and is current', colour: 'amber', stopTheLine: false, source: 'real',
      detail: 'runbooks/checkout.md was last edited 14 months ago and never mentions refunds.', receipts: [{ label: 'runbooks/checkout.md', url: `${SHOP_REPO}/blob/release-4.2/runbooks/checkout.md` }] },
    { id: 'size', group: 'change', title: 'Size and spread', colour: 'green', stopTheLine: false, source: 'real',
      detail: '9 files in 2 services.', receipts: [{ label: 'Diff', url: `${SHOP_REPO}/compare/stable-4.1...release-4.2` }] },
    { id: 'one-way', group: 'change', title: 'One-way changes', colour: 'green', stopTheLine: false, source: 'real',
      detail: 'The refunds table migration can be rolled back.', receipts: [{ label: 'migrations/' }] },
    { id: 'rollback', group: 'change', title: 'Rollback ready', colour: 'green', stopTheLine: false, source: 'real',
      detail: 'Rollback was exercised on 4.1, 6 days ago.', receipts: [{ label: 'Deploy history' }] },
    { id: 'security', group: 'change', title: 'Known security holes', colour: 'green', stopTheLine: false, source: 'real',
      detail: 'No open critical Dependabot alerts.', receipts: [{ label: 'Dependabot' }] },
    { id: 'e2e', group: 'evidence', title: 'End-to-end tests', colour: 'red', stopTheLine: true, source: 'real',
      detail: 'Passed, but on yesterday\'s commit. Three changes were merged after that run.', receipts: [{ label: 'GitHub Actions runs', url: `${SHOP_REPO}/actions` }] },
    { id: 'late-changes', group: 'evidence', title: 'Late changes', colour: 'amber', stopTheLine: false, source: 'real',
      detail: '3 commits merged after the last full test run.', receipts: [{ label: 'Commits', url: `${SHOP_REPO}/commits/release-4.2` }] },
    { id: 'recent-release', group: 'timing', title: 'Recent major release', colour: 'green', stopTheLine: false, source: 'real',
      detail: 'Last checkout release was 6 days ago.', receipts: [{ label: 'Amplify deploy history' }] },
    { id: 'clashes', group: 'timing', title: 'Release calendar clashes', colour: 'amber', stopTheLine: false, source: 'simulated', timeDependent: true,
      detail: 'Payments releases 7.1 at 4:00 pm today and is watched until Tuesday.', receipts: [{ label: 'Shared release calendar (seeded)' }] },
    { id: 'time-of-day', group: 'timing', title: 'Time of day', colour: 'amber', stopTheLine: false, source: 'real', timeDependent: true,
      detail: 'Friday afternoon, the day before a holiday weekend.', receipts: [{ label: 'Clock and owners\' time zone' }] },
  ];
}

const overlaps = (at: Date, from: string, to: string) => at >= new Date(from) && at < new Date(to);

/** Re-evaluate the clock-dependent signals for a future hour. */
export function signalsAtHour(at: Date, base: Signal[]): Signal[] {
  const lt = localTime(at, DEMO_TZ);
  return base.map((s) => {
    switch (s.id) {
      case 'on-call': {
        const shift = ON_CALL.find((o) => overlaps(at, o.from, o.to));
        if (!shift) return { ...s, colour: 'red', detail: 'Nobody is on call.' };
        return shift.monthsOnRota < 1
          ? { ...s, colour: 'amber', detail: `${shift.name} is on call.` }
          : { ...s, colour: 'green', detail: `${shift.name} is on call.` };
      }
      case 'people-away': {
        const away = DEMO_HOLIDAYS.includes(lt.isoDate) || dayBeforeHoliday(lt.isoDate, DEMO_HOLIDAYS)
          || (lt.weekday === 0 || lt.weekday === 6);
        return away ? s : { ...s, colour: 'green', detail: 'All owners are working.' };
      }
      case 'clashes': {
        const clash = OTHER_RELEASES.find((e) => overlaps(at, e.from, e.to));
        return clash ? { ...s, colour: 'amber', detail: `${clash.title} is in progress.` } : { ...s, colour: 'green', detail: 'No other release on shared services.' };
      }
      case 'time-of-day': {
        const risky = isRiskyHour(lt);
        return risky ? { ...s, colour: 'amber', detail: `Risky time: ${risky}.` } : { ...s, colour: 'green', detail: 'Within working hours.' };
      }
      case 'recent-release': {
        if (s.ageHours === undefined) return s;
        const age = s.ageHours + (at.getTime() - DEMO_NOW.getTime()) / 3_600_000;
        return age < 48 ? s : { ...s, colour: 'green', detail: 'The previous release has been out for more than two days.' };
      }
      default:
        return s;
    }
  });
}
