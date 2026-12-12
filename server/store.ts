// Where the server keeps state. In the cloud: the app's Amplify Gen 3 Postgres
// backend, reached as service_role (signed with the deployment's own AWS role;
// no keys). Locally and in tests: memory.

import { createClient } from '@aws-amplifygen3/backend-client-js';
import { fromNodeProviderChain } from '@aws-sdk/credential-providers';
import type { Signal } from '../src/engine/types';
import type { DrillState } from './drill';

export interface SignalSnapshot { signals: Signal[]; fetchedAt: string }
export interface SignoffRow { ownerId: string; status: 'IN' | 'CONCERN' | 'WAITING'; updatedAt: string }

export interface DrillReportRow { id: string; roomId: string; finishedAt: string; verdict: string; report: unknown }

export interface Store {
  getSnapshot(roomId: string): Promise<SignalSnapshot | null>;
  putSnapshot(roomId: string, s: SignalSnapshot): Promise<void>;
  getSignoffs(roomId: string): Promise<SignoffRow[]>;
  putSignoff(roomId: string, row: SignoffRow): Promise<void>;
  clearSignoffs(roomId: string): Promise<void>;
  getBriefing(key: string): Promise<string | null>;
  putBriefing(key: string, text: string): Promise<void>;
  /** Adds one to today's AI call count and returns the new total. */
  countAiCall(day: string): Promise<number>;
  getAiCalls(day: string): Promise<number>;
  getDrill(roomId: string): Promise<DrillState | null>;
  putDrill(roomId: string, d: DrillState | null): Promise<void>;
  saveReport(row: DrillReportRow): Promise<void>;
  listReports(roomId: string, limit: number): Promise<(Omit<DrillReportRow, 'report'> & { scheduled?: boolean })[]>;
  getReport(id: string): Promise<DrillReportRow | null>;
}

export function memoryStore(): Store {
  const snaps = new Map<string, SignalSnapshot>();
  const signoffs = new Map<string, Map<string, SignoffRow>>();
  const briefings = new Map<string, string>();
  const usage = new Map<string, number>();
  const drills = new Map<string, DrillState>();
  const reports = new Map<string, DrillReportRow>();
  return {
    async saveReport(r) { reports.set(r.id, r); },
    async listReports(roomId, limit) {
      return [...reports.values()].filter((r) => r.roomId === roomId).sort((a, b) => b.finishedAt.localeCompare(a.finishedAt)).slice(0, limit)
        .map(({ report: r, ...rest }) => ({ ...rest, scheduled: Boolean((r as { drill?: { scheduled?: boolean } })?.drill?.scheduled) }));
    },
    async getReport(id) { return reports.get(id) ?? null; },
    async getDrill(id) { return drills.get(id) ?? null; },
    async putDrill(id, d) { if (d) drills.set(id, d); else drills.delete(id); },
    async getSnapshot(id) { return snaps.get(id) ?? null; },
    async putSnapshot(id, s) { snaps.set(id, s); },
    async getSignoffs(id) { return [...(signoffs.get(id)?.values() ?? [])]; },
    async putSignoff(id, row) { if (!signoffs.has(id)) signoffs.set(id, new Map()); signoffs.get(id)!.set(row.ownerId, row); },
    async clearSignoffs(id) { signoffs.delete(id); },
    async getBriefing(k) { return briefings.get(k) ?? null; },
    async putBriefing(k, t) { briefings.set(k, t); },
    async countAiCall(d) { const n = (usage.get(d) ?? 0) + 1; usage.set(d, n); return n; },
    async getAiCalls(d) { return usage.get(d) ?? 0; },
  };
}

export function backendStore(url: string): Store {
  const db = createClient(url, { awsCredentialsProvider: fromNodeProviderChain() });
  const check = <T extends { error: unknown }>(r: T): T => { if (r.error) throw new Error(JSON.stringify(r.error)); return r; };
  return {
    async getSnapshot(id) {
      const { data } = check(await db.from('signal_snapshots').select('signals, fetched_at').eq('room_id', id).maybeSingle());
      return data ? { signals: data.signals as Signal[], fetchedAt: data.fetched_at as string } : null;
    },
    async putSnapshot(id, s) {
      check(await db.from('signal_snapshots').upsert({ room_id: id, signals: s.signals, fetched_at: s.fetchedAt }));
    },
    async getSignoffs(id) {
      const { data } = check(await db.from('signoffs').select('owner_id, status, updated_at').eq('room_id', id));
      return (data ?? []).map((r: Record<string, string>) => ({ ownerId: r.owner_id, status: r.status as SignoffRow['status'], updatedAt: r.updated_at }));
    },
    async putSignoff(id, row) {
      check(await db.from('signoffs').upsert({ room_id: id, owner_id: row.ownerId, status: row.status, updated_at: row.updatedAt }));
    },
    async clearSignoffs(id) { check(await db.from('signoffs').delete().eq('room_id', id)); },
    async getBriefing(k) {
      const { data } = check(await db.from('briefings').select('text').eq('key', k).maybeSingle());
      return (data?.text as string) ?? null;
    },
    async putBriefing(k, t) { check(await db.from('briefings').upsert({ key: k, text: t })); },
    async countAiCall(day) {
      const { data } = check(await db.rpc('count_ai_call', { p_day: day }));
      return Number(data);
    },
    async getAiCalls(day) {
      const { data } = check(await db.from('ai_usage').select('calls').eq('day', day).maybeSingle());
      return Number(data?.calls ?? 0);
    },
    async getDrill(id) {
      const { data } = check(await db.from('drills').select('state').eq('room_id', id).maybeSingle());
      return (data?.state as DrillState) ?? null;
    },
    async putDrill(id, d) {
      if (d) check(await db.from('drills').upsert({ room_id: id, state: d, updated_at: new Date().toISOString() }));
      else check(await db.from('drills').delete().eq('room_id', id));
    },
    async saveReport(r) {
      check(await db.from('drill_reports').upsert({ id: r.id, room_id: r.roomId, finished_at: r.finishedAt, verdict: r.verdict, report: r.report }));
    },
    async listReports(roomId, limit) {
      const { data } = check(await db.from('drill_reports').select('id, room_id, finished_at, verdict, scheduled:report->drill->scheduled').eq('room_id', roomId).order('finished_at', { ascending: false }).limit(limit));
      return (data ?? []).map((r: { id: string; room_id: string; finished_at: string; verdict: string; scheduled: unknown }) => ({ id: r.id, roomId: r.room_id, finishedAt: r.finished_at, verdict: r.verdict, scheduled: r.scheduled === true }));
    },
    async getReport(id) {
      const { data } = check(await db.from('drill_reports').select('id, room_id, finished_at, verdict, report').eq('id', id).maybeSingle());
      return data ? { id: data.id as string, roomId: data.room_id as string, finishedAt: data.finished_at as string, verdict: data.verdict as string, report: data.report } : null;
    },
  };
}
