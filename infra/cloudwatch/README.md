# Real CloudWatch alarm for the fire drill (preview only)

The drill publishes each failed refund on the practice copy as the metric
`FireDrill/RefundErrors` (dimension `Service=checkout-practice`). A CloudWatch
alarm on that metric decides when on-call is paged. Without `CW_ALARM_NAME`
the server falls back to its built-in alarm rule.

All of this fits the CloudWatch free tier (10 alarms, 10 custom metrics, 1M API requests).

Files:
- `alarm.json`: the alarm (Sum of RefundErrors >= 3 over 1 minute, missing data is OK).
- `trust.json`: lets Amplify Gen 3 preview, and only preview, assume the role.
- `perms.json`: Amplify's baseline permissions plus the CloudWatch calls the drill makes,
  limited to the FireDrill namespace and the one alarm.
