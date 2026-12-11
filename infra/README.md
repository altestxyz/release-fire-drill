# AWS pieces for preview (all free tier)

Run from the repo root with your `aws login` session (us-east-2). Preview only: never point
any of this at the production environment.

| Piece | Name | Why |
|---|---|---|
| CloudWatch alarm | `fire-drill-refund-errors` | Decides when on-call is paged (`cloudwatch/alarm.json`) |
| SNS topic | `fire-drill-oncall` | The alarm's action, and the Step Functions page. Delivered to `<preview URL>/api/sns` over HTTPS |
| SNS topic | `fire-drill-alerts` | Verdict changes (GO/HOLD), e-mail subscribers |
| Step Functions | `fire-drill` (Standard) | Pages on-call, waits for "I'm on it" (task token), 5-minute timeout (`stepfunctions/drill.asl.json`) |
| CloudWatch dashboard | `release-fire-drill` | `cloudwatch/dashboard.json` |

Preview environment variables (plain, not secret):
`SNS_ONCALL_TOPIC_ARN`, `SNS_ALERTS_TOPIC_ARN`, `DRILL_STATE_MACHINE_ARN`, `CW_DASHBOARD_NAME`.

Add to the preview role's policy (`cloudwatch/perms.json`):
- `sns:Publish` on the alerts topic
- `states:StartExecution` on the state machine
- `states:SendTaskSuccess` (on the state machine ARN; use `*` only if that is refused)

The state machine's own role trusts `states.amazonaws.com` and may only `sns:Publish` to the on-call topic.
