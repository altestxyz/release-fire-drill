import { createSign, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { drillEvent, isSnsUrl, stringToSign, verifySns, type SnsEnvelope } from './sns';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const TOPIC = 'arn:aws:sns:us-east-2:111122223333:fire-drill-oncall';

function signed(over: Partial<SnsEnvelope> = {}): SnsEnvelope {
  const m: SnsEnvelope = {
    Type: 'Notification', MessageId: 'm1', TopicArn: TOPIC, Message: '{"AlarmName":"a","NewStateValue":"ALARM"}',
    Timestamp: new Date().toISOString(), Signature: '', SignatureVersion: '2',
    SigningCertURL: 'https://sns.us-east-2.amazonaws.com/SimpleNotificationService-abc.pem', ...over,
  };
  m.Signature = createSign('RSA-SHA256').update(stringToSign(m)).sign(privateKey, 'base64');
  return m;
}
const opts = { topicArns: [TOPIC], fetchCert: async () => pem };

describe('SNS signature check', () => {
  it('accepts a correctly signed message from our topic', async () => {
    expect(await verifySns(signed(), opts)).toBe(true);
  });
  it('rejects tampering, other topics, and certificates not served by SNS', async () => {
    expect(await verifySns({ ...signed(), Message: '{"type":"page"}' }, opts)).toBe(false);
    expect(await verifySns(signed({ TopicArn: 'arn:aws:sns:us-east-2:1:other' }), opts)).toBe(false);
    expect(await verifySns(signed({ SigningCertURL: 'https://evil.example.com/x.pem' }), opts)).toBe(false);
    expect(await verifySns(signed({ Timestamp: '2020-01-01T00:00:00Z' }), opts)).toBe(false);
  });
  it('only follows confirm links on SNS hosts', () => {
    expect(isSnsUrl('https://sns.us-east-2.amazonaws.com/?Action=ConfirmSubscription&Token=x', 'subscribe')).toBe(true);
    expect(isSnsUrl('https://sns.us-east-2.amazonaws.com.evil.com/?Action=ConfirmSubscription', 'subscribe')).toBe(false);
  });
  it('reads alarm and page messages', () => {
    expect(drillEvent('{"AlarmName":"x","NewStateValue":"ALARM"}')).toEqual({ kind: 'alarm', alarmName: 'x', state: 'ALARM' });
    expect(drillEvent('{"type":"page","drillId":"d","taskToken":"t"}')).toEqual({ kind: 'page', drillId: 'd', taskToken: 't' });
    expect(drillEvent('hello').kind).toBe('other');
  });
});
