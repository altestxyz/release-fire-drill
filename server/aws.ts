// The AWS services around the drill, each optional: without its setting the
// app falls back to doing the step itself, so local runs and tests need no AWS.
//   SNS_ONCALL_TOPIC_ARN   alarm action + Step Functions page topic, delivered to /api/sns
//   SNS_ALERTS_TOPIC_ARN   verdict-change alerts (e-mail subscribers)
//   DRILL_STATE_MACHINE_ARN the drill workflow in Step Functions
//   CW_DASHBOARD_NAME       CloudWatch dashboard linked from the room

export interface AwsOps {
  region: string;
  oncallTopicArn?: string;
  alertsTopicArn?: string;
  stateMachineArn?: string;
  dashboardName?: string;
  startDrillWorkflow?(drillId: string): Promise<string>;
  sendTaskSuccess?(token: string, output: unknown): Promise<void>;
  publishAlert?(subject: string, message: string): Promise<void>;
}

export const consoleUrls = (region: string) => ({
  execution: (arn: string) => `https://${region}.console.aws.amazon.com/states/home?region=${region}#/v2/executions/details/${arn}`,
  dashboard: (name: string) => `https://${region}.console.aws.amazon.com/cloudwatch/home?region=${region}#dashboards/dashboard/${encodeURIComponent(name)}`,
});

export async function awsOps(env: NodeJS.ProcessEnv): Promise<AwsOps> {
  const region = env.CW_REGION ?? env.AWS_REGION ?? 'us-east-2';
  const ops: AwsOps = {
    region,
    oncallTopicArn: env.SNS_ONCALL_TOPIC_ARN || undefined,
    alertsTopicArn: env.SNS_ALERTS_TOPIC_ARN || undefined,
    stateMachineArn: env.DRILL_STATE_MACHINE_ARN || undefined,
    dashboardName: env.CW_DASHBOARD_NAME || undefined,
  };
  if (ops.stateMachineArn) {
    const sfn = await import('@aws-sdk/client-sfn');
    const client = new sfn.SFNClient({ region });
    ops.startDrillWorkflow = async (drillId) => {
      const r = await client.send(new sfn.StartExecutionCommand({ stateMachineArn: ops.stateMachineArn, name: drillId, input: JSON.stringify({ drillId }) }));
      return r.executionArn!;
    };
    ops.sendTaskSuccess = async (token, output) => {
      await client.send(new sfn.SendTaskSuccessCommand({ taskToken: token, output: JSON.stringify(output) }));
    };
  }
  if (ops.alertsTopicArn) {
    const sns = await import('@aws-sdk/client-sns');
    const client = new sns.SNSClient({ region });
    ops.publishAlert = async (subject, message) => {
      await client.send(new sns.PublishCommand({ TopicArn: ops.alertsTopicArn, Subject: subject.slice(0, 99), Message: message }));
    };
  }
  return ops;
}
