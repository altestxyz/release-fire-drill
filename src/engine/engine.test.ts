import { describe, expect, it } from 'vitest';
import {
  DEMO_NOW, decide, forecast, initialSignals, nextSafeTime, report, signalsAtHour, tally,
  type ChainLink, type Signal,
} from './index';

const sig = (over: Partial<Signal>): Signal => ({
  id: 'x', group: 'health', title: 'X', colour: 'green', detail: '', stopTheLine: false,
  source: 'real', receipts: [], ...over,
});

describe('decide', () => {
  it('HOLDs on a stop-the-line red even when everything else is green', () => {
    const r = decide([sig({ id: 'a', stopTheLine: true, colour: 'red' }), sig({ id: 'b' })]);
    expect(r.verdict).toBe('HOLD');
    expect(r.drivers).toEqual(['a']);
  });
  it("says CAN'T TELL on a stop-the-line grey instead of guessing GO", () => {
    expect(decide([sig({ stopTheLine: true, colour: 'grey' })]).verdict).toBe('CANT_TELL');
  });
  it('red beats grey', () => {
    const r = decide([sig({ id: 'g', stopTheLine: true, colour: 'grey' }), sig({ id: 'r', stopTheLine: true, colour: 'red' })]);
    expect(r.verdict).toBe('HOLD');
  });
  it('a grey on an ordinary signal does not block', () => {
    expect(decide([sig({ colour: 'grey' })]).verdict).toBe('GO');
  });
  it('three ambers stack into a HOLD', () => {
    const r = decide([sig({ id: '1', colour: 'amber' }), sig({ id: '2', colour: 'amber' }), sig({ id: '3', colour: 'amber' })]);
    expect(r.verdict).toBe('HOLD');
    expect(r.reasons[0]).toMatch(/add up/);
  });
  it('two ambers is GO with things to watch', () => {
    const r = decide([sig({ id: '1', colour: 'amber' }), sig({ id: '2', colour: 'amber' })]);
    expect(r.verdict).toBe('GO');
    expect(r.watch).toHaveLength(2);
  });
});

describe('demo team story', () => {
  it('opens on HOLD with 18 signals', () => {
    const s = initialSignals();
    expect(s).toHaveLength(18);
    expect(decide(s).verdict).toBe('HOLD');
    expect(tally(s).total).toBe(18);
  });
  it('stays HOLD after the owner joins and tests rerun green: the code is ready, the team is not', () => {
    const s = initialSignals({ checkout: true, payments: true, database: true })
      .map((x) => (x.id === 'e2e' || x.id === 'late-changes' ? { ...x, colour: 'green' as const } : x));
    const r = decide(s);
    expect(r.verdict).toBe('HOLD');
    expect(r.drivers.sort()).toEqual(['clashes', 'on-call', 'people-away', 'runbook', 'time-of-day'].sort());
  });
  it('finds Tuesday 10 am Pacific as the next safe time once the runbook is fixed', () => {
    const s = initialSignals({ checkout: true, payments: true, database: true })
      .map((x) => (['e2e', 'late-changes', 'runbook'].includes(x.id) ? { ...x, colour: 'green' as const } : x));
    const slot = nextSafeTime(forecast(s, signalsAtHour, DEMO_NOW));
    expect(slot?.start.toISOString()).toBe('2027-01-19T18:00:00.000Z'); // Tue 10:00 PT
  });
  it('with the stale runbook still amber, Tuesday 10 am is GO with one thing to watch', () => {
    const s = initialSignals({ checkout: true, payments: true, database: true })
      .map((x) => (['e2e', 'late-changes'].includes(x.id) ? { ...x, colour: 'green' as const } : x));
    const slot = nextSafeTime(forecast(s, signalsAtHour, DEMO_NOW));
    expect(slot?.start.toISOString()).toBe('2027-01-19T18:00:00.000Z');
  });
});

describe('drill report', () => {
  const links = (over: Partial<Record<ChainLink['id'], Partial<ChainLink>>> = {}): ChainLink[] =>
    (['alarm', 'page', 'owner', 'runbook', 'rollback', 'fix'] as const).map((id, i) => ({
      id, title: id, status: 'ok', atSeconds: (i + 1) * 60, detail: '', ...over[id],
    }));
  it('GO when every link holds', () => {
    expect(report(links()).verdict).toBe('GO');
  });
  it('a muted alarm breaks the chain at step one and the passing fix goes unseen', () => {
    const r = report(links({ alarm: { status: 'broken', atSeconds: undefined } }));
    expect(r.verdict).toBe('HOLD');
    expect(r.firstBreak).toBe('alarm');
    expect(r.fixUnseen).toBe(true);
    expect(r.summary).toMatch(/nobody would have seen it/);
  });
  it('a missing runbook section is a HOLD even though the fix passed', () => {
    const r = report(links({ runbook: { status: 'broken' } }));
    expect(r.firstBreak).toBe('runbook');
    expect(r.fixUnseen).toBe(false);
  });
});
