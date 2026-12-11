import { defineFunction } from '@aws-amplify/backend';

/** Writes the short AI briefing for a room. Cached per signal state and capped per day. */
export const briefing = defineFunction({
  name: 'briefing',
  entry: './handler.ts',
  timeoutSeconds: 30,
  environment: {
    BEDROCK_MODEL_ID: 'us.amazon.nova-micro-v1:0',
    MAX_CALLS_PER_DAY: '200',
    AI_ENABLED: 'true',
  },
  resourceGroupName: 'data',
});
