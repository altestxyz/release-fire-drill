# Release Fire Drill: working notes for coding agents

- Hackathon entry: AWS Amplify Your Ideas, deadline 15 Jan 2027 11:59 PM PT. App must stay on the Amplify free (Basic) plan.
- Rules decide verdicts (`src/engine`); AI only explains. Never let a model output change a verdict.
- Keep `src/engine` pure (no AWS imports) so it runs in browser, Lambda and tests.
- Judges must get in with no sign-up: guest access and the seeded demo team are the default page.
- Amplify Gen 3 (`amplify.jsonc`, `aws amplifygen3`), not Gen 2. Follow the aws-amplify skill. Schema changes are new files in `migrations/`; never edit an applied one.
- Gen 3 has no realtime, cron or standalone functions: poll `/api`, schedule from GitHub Actions.
- Never deploy per drill or create environments per drill.
- Cap Bedrock spend: cache briefings, daily cap on live drills, kill switch that falls back to the recorded drill.
- Run `npm test` and `npm run build` before pushing.
- Plain language in all user-facing text.
