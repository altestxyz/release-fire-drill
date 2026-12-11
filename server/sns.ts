// Amazon SNS delivers to the app over HTTPS. Every message is signed by AWS;
// we check the signature against AWS's certificate before acting on it.
import { createVerify } from 'node:crypto';

export interface SnsEnvelope {
  Type: 'Notification' | 'SubscriptionConfirmation' | 'UnsubscribeConfirmation';
  MessageId: string;
  TopicArn: string;
  Message: string;
  Timestamp: string;
  Subject?: string;
  SubscribeURL?: string;
  Token?: string;
  Signature: string;
  SignatureVersion: string;
  SigningCertURL: string;
}

const AWS_HOST = /^sns\.[a-z0-9-]+\.amazonaws\.com$/;

/** Only certificates and confirm links served by SNS itself are trusted. */
export function isSnsUrl(raw: string | undefined, kind: 'cert' | 'subscribe'): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || !AWS_HOST.test(u.hostname)) return false;
    return kind === 'cert' ? u.pathname.endsWith('.pem') : u.searchParams.get('Action') === 'ConfirmSubscription';
  } catch {
    return false;
  }
}

export function stringToSign(m: SnsEnvelope): string {
  const keys = m.Type === 'Notification'
    ? ['Message', 'MessageId', ...(m.Subject !== undefined ? ['Subject'] : []), 'Timestamp', 'TopicArn', 'Type']
    : ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'];
  return keys.map((k) => `${k}\n${(m as unknown as Record<string, string>)[k]}\n`).join('');
}

type CertFetch = (url: string) => Promise<string>;
const certCache = new Map<string, string>();
const defaultCertFetch: CertFetch = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`cert ${r.status}`);
  return r.text();
};

export async function verifySns(m: SnsEnvelope, opts: { topicArns: string[]; fetchCert?: CertFetch; now?: Date }): Promise<boolean> {
  if (!m || !opts.topicArns.includes(m.TopicArn)) return false;
  if (!isSnsUrl(m.SigningCertURL, 'cert')) return false;
  if (m.SignatureVersion !== '1' && m.SignatureVersion !== '2') return false;
  const age = (opts.now ?? new Date()).getTime() - new Date(m.Timestamp).getTime();
  if (!(age < 60 * 60_000)) return false;
  let cert = certCache.get(m.SigningCertURL);
  if (!cert) {
    cert = await (opts.fetchCert ?? defaultCertFetch)(m.SigningCertURL);
    certCache.set(m.SigningCertURL, cert);
  }
  const v = createVerify(m.SignatureVersion === '1' ? 'RSA-SHA1' : 'RSA-SHA256');
  v.update(stringToSign(m));
  try {
    return v.verify(cert, m.Signature, 'base64');
  } catch {
    return false;
  }
}

/** What the drill cares about in an SNS message. */
export type DrillEvent =
  | { kind: 'alarm'; alarmName: string; state: string }
  | { kind: 'page'; drillId: string; taskToken: string }
  | { kind: 'page_timeout'; drillId: string }
  | { kind: 'start_drill'; alarmMuted: boolean }
  | { kind: 'tick' }
  | { kind: 'other' };

export function drillEvent(message: string): DrillEvent {
  try {
    const m = JSON.parse(message);
    if (m.AlarmName && m.NewStateValue) return { kind: 'alarm', alarmName: m.AlarmName, state: m.NewStateValue };
    if (m.type === 'page' && m.drillId && m.taskToken) return { kind: 'page', drillId: m.drillId, taskToken: m.taskToken };
    if (m.type === 'page_timeout' && m.drillId) return { kind: 'page_timeout', drillId: m.drillId };
    if (m.type === 'start_drill') return { kind: 'start_drill', alarmMuted: m.alarmMuted === true };
    if (m.type === 'tick') return { kind: 'tick' };
  } catch { /* not JSON */ }
  return { kind: 'other' };
}
