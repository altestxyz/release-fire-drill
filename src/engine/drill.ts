// The 2 a.m. chain: each link a real incident would pass through, in order.
// A drill records what happened at each link; these rules grade it.

export type LinkId = 'alarm' | 'page' | 'owner' | 'runbook' | 'rollback' | 'fix';
/** waiting: the step cannot run yet (for example the AI fix agent before AI is available); it never counts as a break. */
export type LinkStatus = 'ok' | 'slow' | 'broken' | 'not_reached' | 'running' | 'waiting';

export interface ChainLink {
  id: LinkId;
  title: string;
  status: LinkStatus;
  /** Seconds from fault start to this link completing, when it completed. */
  atSeconds?: number;
  detail: string;
  receiptUrl?: string;
}

export const LINK_ORDER: LinkId[] = ['alarm', 'page', 'owner', 'runbook', 'rollback', 'fix'];

/** Targets, in seconds. Slower than this is "slow" (amber), not broken. */
export const TARGETS: Record<LinkId, number> = {
  alarm: 5 * 60,
  page: 10 * 60,
  owner: 15 * 60,
  runbook: 20 * 60,
  rollback: 30 * 60,
  fix: 60 * 60,
};

export function gradeLink(id: LinkId, completedAt: number | undefined, failed: boolean): LinkStatus {
  if (failed) return 'broken';
  if (completedAt === undefined) return 'not_reached';
  return completedAt > TARGETS[id] ? 'slow' : 'ok';
}

/**
 * Once a link breaks, every later link that depends on a human being told
 * is "not reached", even if a machine finished it. The agent's fix can still
 * exist, but nobody would see it: that is the point of the drill.
 */
export function propagate(links: ChainLink[]): ChainLink[] {
  const sorted = [...links].sort((a, b) => LINK_ORDER.indexOf(a.id) - LINK_ORDER.indexOf(b.id));
  const humanLinks: LinkId[] = ['page', 'owner', 'runbook', 'rollback'];
  let broken = false;
  return sorted.map((l) => {
    if (broken && humanLinks.includes(l.id) && l.status !== 'broken') {
      return { ...l, status: 'not_reached', detail: l.id === 'page' ? 'Nobody was told, so nobody was paged.' : `Nobody was told, so this step never started. ${l.detail}`.trim() };
    }
    if (l.status === 'broken' && (l.id === 'alarm' || l.id === 'page')) broken = true;
    return l;
  });
}

export interface DrillReport {
  verdict: 'GO' | 'HOLD';
  firstBreak: LinkId | null;
  timeToAlarm?: number;
  timeToFix?: number;
  fixUnseen: boolean;
  summary: string;
}

export function report(links: ChainLink[]): DrillReport {
  const chain = propagate(links);
  const find = (id: LinkId) => chain.find((l) => l.id === id);
  const firstBreak = chain.find((l) => l.status === 'broken' || l.status === 'not_reached')?.id ?? null;
  const stillRunning = chain.some((l) => l.status === 'running');
  const fix = find('fix');
  const alarm = find('alarm');
  const fixUnseen = fix?.status === 'ok' && chain.some((l) => l.id !== 'fix' && l.status === 'not_reached');
  const verdict = firstBreak ? 'HOLD' : 'GO';
  let summary: string;
  if (!firstBreak && stillRunning) summary = 'Drill in progress.';
  else if (!firstBreak) summary = 'Every link held. If this breaks tonight, the team will cope.';
  else if (fixUnseen) summary = `A passing fix existed, but the chain broke at "${find(firstBreak)!.title}", so nobody would have seen it.`;
  else summary = `The chain breaks at "${find(firstBreak)!.title}".`;
  return {
    verdict,
    firstBreak,
    timeToAlarm: alarm?.status === 'ok' || alarm?.status === 'slow' ? alarm.atSeconds : undefined,
    timeToFix: fix?.status === 'ok' || fix?.status === 'slow' ? fix.atSeconds : undefined,
    fixUnseen,
    summary,
  };
}
