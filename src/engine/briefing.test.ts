import { describe, expect, it } from 'vitest';
import { briefingKey, briefingPrompt, checkBriefing, decide, initialSignals } from './index';

const signals = initialSignals();

describe('briefing', () => {
  it('prompt states the fixed verdict and lists only non-green signals', () => {
    const p = briefingPrompt('checkout 4.2', decide(signals), signals);
    expect(p).toMatch(/verdict, already decided by fixed rules, is HOLD/);
    expect(p).toMatch(/\[e2e\] RED/);
    expect(p).not.toMatch(/\[security\]/);
  });
  it('keeps cited sentences and drops uncited or invented ones', () => {
    const raw = 'Tests ran on old code [e2e]. Sam has not joined [owners-in]. Also the CEO is on holiday. The moon is full [moon].';
    const c = checkBriefing(raw, signals);
    expect(c.kept).toBe(2);
    expect(c.text).toBe('Tests ran on old code [e2e]. Sam has not joined [owners-in].');
    expect(c.dropped).toHaveLength(2);
  });
  it('keeps version numbers like 7.1 inside one sentence', () => {
    const c = checkBriefing('Payments ships 7.1 at 4 pm today [clashes]. Tests ran on v4.1 code [e2e].', signals);
    expect(c.kept).toBe(2);
    expect(c.text).toBe('Payments ships 7.1 at 4 pm today [clashes]. Tests ran on v4.1 code [e2e].');
  });
  it('cache key changes only when a signal changes', () => {
    const a = briefingKey('r', signals);
    expect(briefingKey('r', initialSignals())).toBe(a);
    expect(briefingKey('r', initialSignals({ checkout: true, payments: true, database: true }))).not.toBe(a);
  });
});
