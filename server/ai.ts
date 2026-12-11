// Where AI text comes from. Deployed: Amazon Bedrock through the Amplify
// integration. Local preview only: Claude Code on the developer's machine
// (`claude -p`), so the app can be tried with real AI before any AWS spend.
import { spawn } from 'node:child_process';
import { createAmazonBedrock } from '@ai-sdk/amazon-bedrock';
import { fromNodeProviderChain } from '@aws-sdk/credential-providers';
import { generateText } from 'ai';

export type Generate = (prompt: string) => Promise<string>;

export function pickProvider(env: NodeJS.ProcessEnv): { name: string; generate: Generate } | null {
  if (env.AI_PROVIDER === 'claude-cli') {
    if (env.AMPLIFY_BACKEND_URL) throw new Error('AI_PROVIDER=claude-cli is for local preview only');
    return { name: 'claude-cli', generate: claudeCli(env.CLAUDE_BIN ?? 'claude') };
  }
  const modelId = env.BEDROCK_MODEL_ID ?? env.AI_MODEL_ID;
  if (!modelId) return null;
  return { name: `bedrock:${modelId}`, generate: bedrock(modelId, env.BEDROCK_REGION) };
}

function bedrock(modelId: string, region?: string): Generate {
  return async (prompt) => {
    const provider = createAmazonBedrock({ region, credentialProvider: fromNodeProviderChain() });
    const { text, usage } = await generateText({ model: provider(modelId), prompt, temperature: 0.2, maxOutputTokens: 300 });
    console.log(JSON.stringify({ msg: 'ai', provider: 'bedrock', inputTokens: usage.inputTokens, outputTokens: usage.outputTokens }));
    return text;
  };
}

/** Runs `claude -p` with the prompt on stdin and one turn: text in, text out. */
export function claudeCli(bin: string, timeoutMs = 90_000): Generate {
  return (prompt) => new Promise((resolve, reject) => {
    const child = spawn(bin, ['-p', '--output-format', 'json', '--max-turns', '1'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('claude -p timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude -p exited ${code}: ${err.slice(0, 300)}`));
      try {
        const parsed = JSON.parse(out) as { result?: string; total_cost_usd?: number; usage?: unknown };
        console.log(JSON.stringify({ msg: 'ai', provider: 'claude-cli', usage: parsed.usage }));
        resolve(parsed.result ?? '');
      } catch {
        resolve(out.trim());
      }
    });
    child.stdin.end(prompt);
  });
}
