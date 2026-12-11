import { defineAuth } from '@aws-amplify/backend';

/**
 * Sign-in is optional. Judges and owners open links as guests (Cognito
 * identity pool, unauthenticated role), so nobody needs an account or a
 * verification email. Email sign-in exists for teams using it for real.
 */
export const auth = defineAuth({
  loginWith: { email: true },
});
