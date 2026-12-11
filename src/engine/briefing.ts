// The AI explains; it never decides. This builds the briefing prompt and
// checks the answer: every sentence must cite a receipt id the app already
// holds, and anything else is removed before it is shown.

import type { Signal, VerdictResult } from './types';

export function briefingPrompt(release: string, result: VerdictResult, signals: Signal[]): string {
  const lines = signals
    .filter((s) => s.colour !== 'green')
    .map((s) => `[${s.id}] ${s.colour.toUpperCase()} ${s.title}: ${s.detail}`);
  return [
    `You brief a software team before a release. Release: ${release}.`,
    `The verdict, already decided by fixed rules, is ${result.verdict}. Do not change it or argue with it.`,
    'Write at most 4 short sentences in plain English for a busy engineering lead.',
    'End every sentence with the id of the signal it is based on, in square brackets, like [e2e].',
    'Use only these signals. Do not add facts that are not in them.',
    ...lines,
  ].join('\n');
}

export interface CheckedBriefing {
  text: string;
  kept: number;
  dropped: string[];
}

/** Keep only sentences that cite at least one known signal id and nothing unknown. */
export function checkBriefing(raw: string, signals: Signal[]): CheckedBriefing {
  const known = new Set(signals.map((s) => s.id));
  // Split after ., ! or ? followed by a space or the end (so "7.1" and "v4.2" stay whole),
  // keeping any [signal] citations that come right after the full stop.
  const text = raw.replace(/\s+/g, ' ').trim();
  const sentences = text.split(/(?<=[.!?](?:\s*\[[a-z0-9-]+\])*)\s+(?=[^\s\[])/);
  const kept: string[] = [];
  const dropped: string[] = [];
  for (const s of sentences.map((x) => x.trim()).filter(Boolean)) {
    const ids = [...s.matchAll(/\[([a-z0-9-]+)\]/g)].map((m) => m[1]);
    if (ids.length > 0 && ids.every((id) => known.has(id))) kept.push(s);
    else dropped.push(s);
  }
  return { text: kept.join(' '), kept: kept.length, dropped };
}

/** Stable key so an unchanged room never pays for a second briefing. */
export function briefingKey(release: string, signals: Signal[]): string {
  const s = release + '|' + signals.map((x) => `${x.id}:${x.colour}:${x.detail}`).join('|');
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
