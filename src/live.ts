// Connects the page to the Amplify backend when it is deployed.
// Without amplify_outputs.json (local dev, or a failed backend deploy) the page
// keeps working on its built-in demo data.

import { useEffect, useState } from 'react';
import type { Signal } from './engine';

const outputs = import.meta.glob('../amplify_outputs.json', { eager: true, import: 'default' });
const config = Object.values(outputs)[0] as Record<string, unknown> | undefined;

export const ROOM_ID = 'demo-checkout-4-2';
export const hasBackend = Boolean(config);

export interface LiveRoom {
  signals: Signal[] | null;
  updatedAt: string | null;
  briefing: string | null;
  error: string | null;
}

export function useLiveRoom(): LiveRoom {
  const [state, setState] = useState<LiveRoom>({ signals: null, updatedAt: null, briefing: null, error: null });
  useEffect(() => {
    if (!config) return;
    let unsub: (() => void) | undefined;
    (async () => {
      try {
        const { Amplify } = await import('aws-amplify');
        const { generateClient } = await import('aws-amplify/data');
        type Schema = import('../amplify/data/resource').Schema;
        Amplify.configure(config);
        const client = generateClient<Schema>();
        const apply = (room: { signalsJson?: unknown; updatedAt?: string | null; briefing?: string | null } | null | undefined) => {
          if (!room?.signalsJson) return;
          const raw = typeof room.signalsJson === 'string' ? room.signalsJson : JSON.stringify(room.signalsJson);
          setState((s) => ({ ...s, signals: JSON.parse(raw) as Signal[], updatedAt: room.updatedAt ?? null, briefing: room.briefing ?? s.briefing }));
        };
        const sub = client.models.Room.observeQuery({ filter: { id: { eq: ROOM_ID } } }).subscribe({
          next: ({ items }) => apply(items[0]),
          error: (e: unknown) => setState((s) => ({ ...s, error: String(e) })),
        });
        unsub = () => sub.unsubscribe();
        const b = await client.queries.getBriefing({ roomId: ROOM_ID });
        if (b.data) setState((s) => ({ ...s, briefing: b.data ?? null }));
      } catch (e) {
        setState((s) => ({ ...s, error: String(e) }));
      }
    })();
    return () => unsub?.();
  }, []);
  return state;
}
