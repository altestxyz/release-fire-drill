# Judge sign-in (Amazon Cognito, Lite tier, free up to 10,000 monthly users)

Anyone can read the room. Starting or clearing a drill, posting to Slack, resetting
the demo and owner sign-offs need a signed-in judge once these preview variables are set:
`COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID` (plain, not secret).

    aws cognito-idp create-user-pool --pool-name fire-drill-judges --user-pool-tier LITE \
      --admin-create-user-config AllowAdminCreateUserOnly=true \
      --policies 'PasswordPolicy={MinimumLength=12,RequireUppercase=false,RequireLowercase=true,RequireNumbers=true,RequireSymbols=false}'
    aws cognito-idp create-user-pool-client --user-pool-id <id> --client-name fire-drill-web \
      --no-generate-secret --explicit-auth-flows ALLOW_USER_PASSWORD_AUTH ALLOW_REFRESH_TOKEN_AUTH \
      --prevent-user-existence-errors ENABLED --id-token-validity 8 --token-validity-units IdToken=hours
    aws cognito-idp admin-create-user --user-pool-id <id> --username judge --message-action SUPPRESS
    # The password is typed by the owner in their own terminal; never paste it into chat or commit it.
    aws cognito-idp admin-set-user-password --user-pool-id <id> --username judge --password "$JUDGE_PASSWORD" --permanent

No IAM changes: the browser calls Cognito's public InitiateAuth, and the server checks
tokens against the pool's public keys.
