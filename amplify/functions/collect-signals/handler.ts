import { Amplify } from 'aws-amplify';
import { generateClient } from 'aws-amplify/data';
import { getAmplifyDataClientConfig } from '@aws-amplify/backend/function/runtime';
import { env } from '$amplify/env/collect-signals';
import type { Schema } from '../../data/resource';
import { collectGitHub } from '../../../src/collectors/github';
import { decide, initialSignals } from '../../../src/engine';

const { resourceConfig, libraryOptions } = await getAmplifyDataClientConfig(env);
Amplify.configure(resourceConfig, libraryOptions);
const client = generateClient<Schema>();

export const ROOM_ID = 'demo-checkout-4-2';

/**
 * Replace the seeded values of the GitHub-backed signals with live ones.
 * If GitHub cannot be read, the signal turns grey rather than keeping a stale colour.
 */
export const handler = async () => {
  const seeded = initialSignals();
  let live: Awaited<ReturnType<typeof collectGitHub>> = [];
  try {
    live = await collectGitHub({
      repo: env.SHOP_REPO, baseRef: env.BASE_REF, headRef: env.HEAD_REF,
      feature: env.FEATURE, runbookPath: env.RUNBOOK_PATH,
    });
  } catch (e) {
    console.error('GitHub read failed', e);
  }
  const byId = new Map(live.map((s) => [s.id, s]));
  const signals = seeded.map((s) => byId.get(s.id) ?? (s.source === 'real' && live.length === 0 && ['e2e', 'late-changes', 'runbook', 'security', 'size', 'one-way', 'owners-named'].includes(s.id)
    ? { ...s, colour: 'grey' as const, detail: 'Could not reach GitHub just now.' }
    : s));
  const result = decide(signals);
  const existing = await client.models.Room.get({ id: ROOM_ID });
  const fields = { team: 'Demo team', release: 'Checkout 4.2 (refunds)', verdict: result.verdict, signalsJson: JSON.stringify(signals) };
  const res = existing.data
    ? await client.models.Room.update({ id: ROOM_ID, ...fields })
    : await client.models.Room.create({ id: ROOM_ID, ...fields });
  if (res.errors?.length) throw new Error(JSON.stringify(res.errors));
  console.log(JSON.stringify({ verdict: result.verdict, live: live.length }));
  return { verdict: result.verdict, liveSignals: live.length };
};
