// Entry point for the Amplify Gen 3 Node.js adapter: listens on HOST/PORT.
// Requests under /api come here; everything else is the static site in dist/.
// Locally, SERVE_STATIC=1 also serves dist/ so one command runs the whole app.
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { pickProvider } from './ai';
import { githubCollector, makeApp } from './app';
import { backendStore, memoryStore } from './store';
import { cloudWatchAlarm } from './cloudwatch';
import { awsOps } from './aws';
import { cognitoAuth } from './auth';

const backendUrl = process.env.AMPLIFY_BACKEND_URL;
const ai = pickProvider(process.env);

const alarm = await cloudWatchAlarm(process.env);
const aws = await awsOps(process.env);
const auth = await cognitoAuth(process.env);

const app = makeApp({
  alarm,
  aws,
  auth,
  store: backendUrl ? backendStore(backendUrl) : memoryStore(),
  collect: githubCollector(process.env.GITHUB_READ_TOKEN),
  generate: ai?.generate ?? null,
  aiEnabled: process.env.AI_ENABLED !== 'false',
  maxAiCallsPerDay: Number(process.env.MAX_AI_CALLS_PER_DAY ?? 200),
  slack: {
    webhookUrl: process.env.SLACK_WEBHOOK_URL,
    signingSecret: process.env.SLACK_SIGNING_SECRET,
    appUrl: process.env.AMPLIFY_APP_URL ?? process.env.PUBLIC_APP_URL,
  },
});

if (process.env.SERVE_STATIC === '1') {
  app.use('/*', serveStatic({ root: './dist' }));
}

serve({ fetch: app.fetch, hostname: process.env.HOST ?? '0.0.0.0', port: Number(process.env.PORT ?? 8787) }, (info) =>
  console.log(JSON.stringify({ msg: 'listening', url: `http://localhost:${info.port}`, backend: Boolean(backendUrl), ai: ai?.name ?? 'off', alarm: alarm?.name ?? 'built-in rule', sns: Boolean(aws.oncallTopicArn), stepFunctions: Boolean(aws.stateMachineArn), alerts: Boolean(aws.alertsTopicArn), judgeSignIn: Boolean(auth) })));
