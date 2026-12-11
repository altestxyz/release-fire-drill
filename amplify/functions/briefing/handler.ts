import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { Amplify } from 'aws-amplify';
import { generateClient } from 'aws-amplify/data';
import { getAmplifyDataClientConfig } from '@aws-amplify/backend/function/runtime';
import { env } from '$amplify/env/briefing';
import type { Schema } from '../../data/resource';
import { briefingKey, briefingPrompt, checkBriefing, decide, type Signal } from '../../../src/engine';

const { resourceConfig, libraryOptions } = await getAmplifyDataClientConfig(env);
Amplify.configure(resourceConfig, libraryOptions);
const client = generateClient<Schema>();
const bedrock = new BedrockRuntimeClient({});

const rulesOnly = (reasons: string[]) => `Rules-only summary: ${reasons.slice(0, 3).join(' ')}`;

export const handler: Schema['getBriefing']['functionHandler'] = async (event) => {
  const room = (await client.models.Room.get({ id: event.arguments.roomId })).data;
  if (!room?.signalsJson) return 'No signals yet.';
  const signals = JSON.parse(room.signalsJson as string) as Signal[];
  const result = decide(signals);
  const key = briefingKey(room.release, signals);
  if (room.briefing && room.briefingKey === key) return room.briefing; // cached: costs nothing

  // Kill switch and daily cap protect the account's credits.
  const day = new Date().toISOString().slice(0, 10);
  const usage = (await client.models.Usage.get({ day })).data;
  const used = usage?.aiCalls ?? 0;
  if (env.AI_ENABLED !== 'true' || used >= Number(env.MAX_CALLS_PER_DAY)) return rulesOnly(result.reasons);

  const out = await bedrock.send(new ConverseCommand({
    modelId: env.BEDROCK_MODEL_ID,
    messages: [{ role: 'user', content: [{ text: briefingPrompt(room.release, result, signals) }] }],
    inferenceConfig: { maxTokens: 300, temperature: 0.2 },
  }));
  const raw = out.output?.message?.content?.map((c) => c.text ?? '').join(' ') ?? '';
  const checked = checkBriefing(raw, signals);
  const text = checked.kept > 0 ? checked.text : rulesOnly(result.reasons);

  if (usage) await client.models.Usage.update({ day, aiCalls: used + 1 });
  else await client.models.Usage.create({ day, aiCalls: 1 });
  await client.models.Room.update({ id: room.id, briefing: text, briefingKey: key });
  console.log(JSON.stringify({ tokensIn: out.usage?.inputTokens, tokensOut: out.usage?.outputTokens, dropped: checked.dropped.length }));
  return text;
};
