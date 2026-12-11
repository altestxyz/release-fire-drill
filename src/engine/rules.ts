import type { Signal, VerdictResult } from './types';

/** Three or more ambers add up to a HOLD: small risks stack. */
export const AMBER_HOLD_THRESHOLD = 3;

/**
 * Decide GO / HOLD / CAN'T TELL from signal colours.
 * Fixed, written rules decide; the AI never does. Rules apply in this order:
 *  1. Any red on a stop-the-line signal -> HOLD.
 *  2. Any grey on a stop-the-line signal -> CAN'T TELL (never guess GO).
 *  3. Any other red, or three or more ambers -> HOLD.
 *  4. Otherwise GO, listing any ambers to watch.
 */
export function decide(signals: Signal[]): VerdictResult {
  const stopRed = signals.filter((s) => s.stopTheLine && s.colour === 'red');
  if (stopRed.length > 0) {
    return {
      verdict: 'HOLD',
      reasons: stopRed.map((s) => `${s.title}: ${s.detail}`),
      watch: [],
      drivers: stopRed.map((s) => s.id),
    };
  }

  const stopGrey = signals.filter((s) => s.stopTheLine && s.colour === 'grey');
  if (stopGrey.length > 0) {
    return {
      verdict: 'CANT_TELL',
      reasons: stopGrey.map((s) => `Can't check ${s.title.toLowerCase()}: ${s.detail}`),
      watch: [],
      drivers: stopGrey.map((s) => s.id),
    };
  }

  const otherRed = signals.filter((s) => s.colour === 'red');
  const ambers = signals.filter((s) => s.colour === 'amber');
  if (otherRed.length > 0 || ambers.length >= AMBER_HOLD_THRESHOLD) {
    const drivers = [...otherRed, ...ambers];
    const reasons = drivers.map((s) => `${s.title}: ${s.detail}`);
    if (otherRed.length === 0) {
      reasons.unshift(`${ambers.length} smaller risks add up (the limit is ${AMBER_HOLD_THRESHOLD - 1}).`);
    }
    return { verdict: 'HOLD', reasons, watch: [], drivers: drivers.map((s) => s.id) };
  }

  return {
    verdict: 'GO',
    reasons: ['Every stop-the-line check is green.'],
    watch: ambers.map((s) => `${s.title}: ${s.detail}`),
    drivers: ambers.map((s) => s.id),
  };
}

/** Counts by colour, for the "14 of 18 green" headline. */
export function tally(signals: Signal[]) {
  const t = { green: 0, amber: 0, red: 0, grey: 0, total: signals.length };
  for (const s of signals) t[s.colour] += 1;
  return t;
}
