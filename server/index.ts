// Entry point for the Amplify Gen 3 Node.js adapter: listens on HOST/PORT.
// Requests under /api come here; everything else is the static site in dist/.
import { serve } from '@hono/node-server';
import { createAmazonBedrock } from '@ai-sdk/amazon-bedrock';
import { fromNodeProviderChain } from '@aws-sdk/credential-providers';
import { generateText } from 'ai';
import { githubCollector, makeApp } from './app';
import { backendStore, memoryStore } from './store';

const backendUrl = process.env.AMPLIFY_BACKEND_URL;
const modelId = process.env.BEDROCK_MODEL_ID ?? process.env.AI_MODEL_ID;

const generate = modelId
  ? async (prompt: string) => {
    const bedrock = createAmazonBedrock({ region: process.env.BEDROCK_REGION, credentialProvider: fromNodeProviderChain() });
    const { text, usage } = await generateText({ model: bedrock(modelId), prompt, temperature: 0.2, maxOutputTokens: 300 });
    console.log(JSON.stringify({ msg: 'briefing', inputTokens: usage.inputTokens, outputTokens: usage.outputTokens }));
    return text;
  }
  : null;

const app = makeApp({
  store: backendUrl ? backendStore(backendUrl) : memoryStore(),
  collect: githubCollector(process.env.GITHUB_READ_TOKEN),
  generate,
  aiEnabled: process.env.AI_ENABLED !== 'false',
  maxAiCallsPerDay: Number(process.env.MAX_AI_CALLS_PER_DAY ?? 200),
});

serve({ fetch: app.fetch, hostname: process.env.HOST ?? '0.0.0.0', port: Number(process.env.PORT ?? 8787) }, (info) =>
  console.log(JSON.stringify({ msg: 'listening', port: info.port, backend: Boolean(backendUrl), ai: Boolean(generate) })));
