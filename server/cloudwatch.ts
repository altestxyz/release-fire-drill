// The real alarm: the drill publishes each failed refund as a CloudWatch metric,
// and a CloudWatch alarm on that metric decides when on-call is paged.
// Muting the alarm in a drill uses DisableAlarmActions, the same switch a tired
// engineer flips at 2 a.m., so the drill can show what a muted alarm costs.
import type { Signal } from '../src/engine';

export interface AlarmReading {
  name: string;
  state: 'OK' | 'ALARM' | 'INSUFFICIENT_DATA';
  actionsEnabled: boolean;
  updatedAt: string;
  reason?: string;
  consoleUrl: string;
}

export interface AlarmPort {
  name: string;
  recordErrors(count: number): Promise<void>;
  read(): Promise<AlarmReading | null>;
  setActions(enabled: boolean): Promise<void>;
  /** Put the alarm back to OK so a new drill starts from a quiet alarm. */
  reset(): Promise<void>;
}

export const NAMESPACE = 'FireDrill';
export const METRIC = 'RefundErrors';

/** Real CloudWatch, or null when no alarm is configured (local runs, tests). */
export async function cloudWatchAlarm(env: NodeJS.ProcessEnv): Promise<AlarmPort | null> {
  const name = env.CW_ALARM_NAME;
  if (!name) return null;
  const region = env.CW_REGION ?? env.AWS_REGION ?? 'us-east-2';
  const cw = await import('@aws-sdk/client-cloudwatch');
  const client = new cw.CloudWatchClient({ region });
  const consoleUrl = `https://${region}.console.aws.amazon.com/cloudwatch/home?region=${region}#alarmsV2:alarm/${encodeURIComponent(name)}`;
  return {
    name,
    async recordErrors(count) {
      if (count <= 0) return;
      await client.send(new cw.PutMetricDataCommand({
        Namespace: NAMESPACE,
        MetricData: [{ MetricName: METRIC, Value: count, Unit: 'Count', Dimensions: [{ Name: 'Service', Value: 'checkout-practice' }] }],
      }));
    },
    async read() {
      const r = await client.send(new cw.DescribeAlarmsCommand({ AlarmNames: [name], AlarmTypes: ['MetricAlarm'] }));
      const a = r.MetricAlarms?.[0];
      if (!a) return null;
      return {
        name,
        state: (a.StateValue ?? 'INSUFFICIENT_DATA') as AlarmReading['state'],
        actionsEnabled: a.ActionsEnabled !== false,
        updatedAt: (a.StateUpdatedTimestamp ?? new Date(0)).toISOString(),
        reason: a.StateReason,
        consoleUrl,
      };
    },
    async reset() {
      await client.send(new cw.SetAlarmStateCommand({ AlarmName: name, StateValue: 'OK', StateReason: 'Fire drill starting' }));
    },
    async setActions(enabled) {
      await client.send(enabled ? new cw.EnableAlarmActionsCommand({ AlarmNames: [name] }) : new cw.DisableAlarmActionsCommand({ AlarmNames: [name] }));
    },
  };
}

/** The "Alarms firing or muted" card, from the real alarm. */
export function alarmSignal(a: AlarmReading | null, failed = false): Signal {
  const base = { id: 'alarms', group: 'health' as const, title: 'Alarms firing or muted', stopTheLine: false, source: 'real' as const };
  if (failed || !a) return { ...base, colour: 'grey', detail: failed ? 'Could not read CloudWatch just now.' : 'The refunds alarm was not found in CloudWatch.', receipts: [{ label: 'CloudWatch alarms' }] };
  const receipts = [{ label: `CloudWatch: ${a.name}`, url: a.consoleUrl }];
  if (a.state === 'ALARM') return { ...base, colour: 'red', detail: `The refunds alarm is firing${a.actionsEnabled ? '' : ' and muted, so nobody is being told'}.`, receipts };
  if (!a.actionsEnabled) return { ...base, colour: 'amber', detail: 'The refunds alarm is muted: it would fire, but nobody would be paged.', receipts };
  return { ...base, colour: 'green', detail: 'The refunds alarm is armed and quiet.', receipts };
}
