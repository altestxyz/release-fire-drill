import { authFetch } from './auth';
// Talks to the app's own /api server. Amplify Gen 3 has no realtime
// subscriptions, so the page polls every few seconds; an owner's "I'm in" tap
// shows on every open screen within about 3 seconds.
// If /api is unreachable (plain static hosting, local dev without the server),
// the page keeps working on its built-in demo data.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Signal, VerdictResult } from './engine';

export interface RoomState {
  signals: Signal[];
  verdict: VerdictResult;
  signoffs: Record<string, boolean>;
  fetchedAt: string | null;
  stale: boolean;
  aws?: { dashboardUrl?: string | null; services?: string[] };
}

export interface Live {
  room: RoomState | null;
  online: boolean;
  briefing: string | null;
  briefingSource: string | null;
  setSignoff: (ownerId: string, inRoom: boolean) => Promise<void>;
  resetDemo: () => Promise<void>;
}

const POLL_MS = 3000;

export function useLive(): Live {
  const [room, setRoom] = useState<RoomState | null>(null);
  const [online, setOnline] = useState(false);
  const [briefing, setBriefing] = useState<string | null>(null);
  const [briefingSource, setBriefingSource] = useState<string | null>(null);
  const lastKey = useRef('');

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/room', { cache: 'no-store' });
      if (!r.ok || !r.headers.get('content-type')?.includes('json')) throw new Error(String(r.status));
      const data = (await r.json()) as RoomState;
      setRoom(data);
      setOnline(true);
    } catch {
      setOnline(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  // Ask for a briefing whenever the set of signal colours changes (cached server-side).
  useEffect(() => {
    if (!room) return;
    const key = room.signals.map((s) => `${s.id}:${s.colour}`).join('|');
    if (key === lastKey.current) return;
    lastKey.current = key;
    fetch('/api/briefing', { method: 'POST' })
      .then((r) => r.json())
      .then((b: { text: string; source: string }) => { setBriefing(b.text); setBriefingSource(b.source); })
      .catch(() => undefined);
  }, [room]);

  const post = useCallback(async (path: string, body?: unknown) => {
    const r = await authFetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    if (r.ok) setRoom((await r.json()) as RoomState);
  }, []);

  return {
    room, online, briefing, briefingSource,
    setSignoff: (ownerId, inRoom) => post('/api/signoff', { ownerId, status: inRoom ? 'IN' : 'WAITING' }),
    resetDemo: () => post('/api/reset-demo'),
  };
}
