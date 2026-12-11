// Judge sign-in with Amazon Cognito. Reading the room is open to everyone;
// buttons that change shared state (start a drill, post to Slack, reset) need
// a signed-in judge when COGNITO_USER_POOL_ID and COGNITO_CLIENT_ID are set.

export interface AuthConfig {
  region: string;
  userPoolId: string;
  clientId: string;
  /** Returns the username for a valid Cognito ID token, or null. */
  verify(token: string): Promise<string | null>;
}

export async function cognitoAuth(env: NodeJS.ProcessEnv): Promise<AuthConfig | null> {
  const userPoolId = env.COGNITO_USER_POOL_ID;
  const clientId = env.COGNITO_CLIENT_ID;
  if (!userPoolId || !clientId) return null;
  const { CognitoJwtVerifier } = await import('aws-jwt-verify');
  const verifier = CognitoJwtVerifier.create({ userPoolId, clientId, tokenUse: 'id' });
  return {
    region: userPoolId.split('_')[0],
    userPoolId,
    clientId,
    async verify(token) {
      try {
        const claims = await verifier.verify(token);
        return String(claims['cognito:username'] ?? claims.sub);
      } catch {
        return null;
      }
    },
  };
}

/** Routes that change shared state and so need a judge when sign-in is on. */
export const PROTECTED = ['/api/drill/start', '/api/drill/stop', '/api/slack/post', '/api/reset-demo', '/api/signoff', '/api/reports/import'];
