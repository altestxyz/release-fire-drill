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

## Scheduled drills (EventBridge Scheduler)

| Piece | Name | Why |
|---|---|---|
| Step Functions | `fire-drill-scheduled` (Standard) | Starts a drill through SNS, then sends a tick every 10 s for 7 minutes (`stepfunctions/scheduled-drill.asl.json`). About 175 state transitions a run (about 750 a month at one run a week), inside the 4,000 free each month. |
| EventBridge Scheduler | `fire-drill-weekly` | Fridays 3 pm Pacific, starts `fire-drill-scheduled` (`scheduler/schedule.json`). |

Roles: the scheduled state machine may `sns:Publish` to `fire-drill-oncall` (it can reuse `fire-drill-stepfunctions`).
The schedule's role trusts `scheduler.amazonaws.com` (aws:SourceAccount) and may only `states:StartExecution` on `fire-drill-scheduled`.
