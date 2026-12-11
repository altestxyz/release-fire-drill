import { defineFunction } from '@aws-amplify/backend';

/** Reads live signals from GitHub every 15 minutes and updates the demo room. */
export const collectSignals = defineFunction({
  name: 'collect-signals',
  entry: './handler.ts',
  schedule: 'every 15m',
  timeoutSeconds: 30,
  environment: {
    SHOP_REPO: 'altestxyz/fire-drill-demo-shop',
    BASE_REF: 'release-4.1',
    HEAD_REF: 'main',
    FEATURE: 'refunds',
    RUNBOOK_PATH: 'runbooks/checkout.md',
  },
  resourceGroupName: 'data',
});
