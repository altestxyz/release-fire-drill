import { decide } from './rules';
import type { Signal, Verdict } from './types';

export interface HourSlot {
  start: Date;
  verdict: Verdict;
  drivers: string[];
  /** Clock-dependent signals still amber in this hour (rota, holidays, clashes, time of day). */
  clockConcerns: string[];
}

/**
 * Re-run the same rules for each hour ahead. Code-related signals are held as
 * they are; time-dependent signals are re-evaluated by `atHour`. Plain
 * calculation, no AI.
 */
export function forecast(
  current: Signal[],
  atHour: (start: Date, base: Signal[]) => Signal[],
  from: Date,
  hours = 7 * 24,
): HourSlot[] {
  const slots: HourSlot[] = [];
  const first = new Date(from);
  first.setUTCMinutes(0, 0, 0);
  first.setUTCHours(first.getUTCHours() + 1);
  for (let i = 0; i < hours; i++) {
    const start = new Date(first.getTime() + i * 3_600_000);
    const signals = atHour(start, current);
    const result = decide(signals);
    const clockConcerns = signals.filter((s) => s.timeDependent && s.colour !== 'green').map((s) => s.id);
    slots.push({ start, verdict: result.verdict, drivers: result.drivers, clockConcerns });
  }
  return slots;
}

/**
 * The first hour that is GO and has nothing on the clock against it, so the
 * suggestion is a genuinely good time, not just a barely-passing one.
 * Falls back to the first plain GO hour if no clear hour exists.
 */
export function nextSafeTime(slots: HourSlot[]): HourSlot | null {
  return (
    slots.find((s) => s.verdict === 'GO' && s.clockConcerns.length === 0) ??
    slots.find((s) => s.verdict === 'GO') ??
    null
  );
}
