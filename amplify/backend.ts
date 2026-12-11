import { defineBackend } from '@aws-amplify/backend';
import { Duration } from 'aws-cdk-lib';
import { Alarm, ComparisonOperator, Metric, TreatMissingData } from 'aws-cdk-lib/aws-cloudwatch';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { auth } from './auth/resource';
import { data } from './data/resource';
import { briefing } from './functions/briefing/resource';
import { collectSignals } from './functions/collect-signals/resource';

const backend = defineBackend({ auth, data, briefing, collectSignals });

// The briefing function may call Amazon Bedrock models, nothing else.
backend.briefing.resources.lambda.addToRolePolicy(new PolicyStatement({
  actions: ['bedrock:InvokeModel', 'bedrock:InvokeModelWithResponseStream'],
  resources: ['arn:aws:bedrock:*::foundation-model/*', 'arn:aws:bedrock:*:*:inference-profile/*'],
}));

// Spend guard: an alarm if AI calls spike (free; shows in CloudWatch).
const monitoring = backend.createStack('monitoring');
new Alarm(monitoring, 'BedrockCallSpike', {
  alarmName: 'fire-drill-bedrock-call-spike',
  alarmDescription: 'More than 300 Bedrock calls in an hour. Check for abuse; set AI_ENABLED=false to stop spend.',
  metric: new Metric({ namespace: 'AWS/Bedrock', metricName: 'Invocations', statistic: 'Sum', period: Duration.hours(1) }),
  threshold: 300,
  evaluationPeriods: 1,
  comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
  treatMissingData: TreatMissingData.NOT_BREACHING,
});

// Collector failures are visible as a real alarm too.
new Alarm(monitoring, 'CollectorErrors', {
  alarmName: 'fire-drill-collector-errors',
  metric: backend.collectSignals.resources.lambda.metricErrors({ period: Duration.minutes(15) }),
  threshold: 1,
  evaluationPeriods: 2,
  comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
  treatMissingData: TreatMissingData.NOT_BREACHING,
});
