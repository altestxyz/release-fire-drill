# Release Fire Drill

**Fire drills for software.** Before a team ships a release, Release Fire Drill
checks whether the code, the people and the timing are all ready, and rehearses
the 2 a.m. failure before it happens: it breaks a practice copy of the service,
then times every link a real incident would pass through (alarm, page, owner,
runbook, rollback, and an AI coding agent's fix graded by the repo's own tests).

The verdict is **GO**, **HOLD** or **CAN'T TELL**. Fixed, written rules decide it;
AI only explains it. Every finding links to its evidence.

Built for the AWS Amplify Your Ideas competition (Workplace Efficiency).

## Try it

Open the live link (coming soon). You land in a seeded demo team with no sign-up.

## How the verdict is decided

1. Any red on a stop-the-line signal means HOLD.
2. Any grey on a stop-the-line signal means CAN'T TELL. It never guesses GO.
3. Any other red, or three or more ambers, means HOLD. Small risks stack.
4. Otherwise GO, with any ambers listed to watch.

On HOLD, the same rules are re-run for every hour of the next seven days to find
the next safe time. The logic lives in [`src/engine`](src/engine) and is covered by tests.

## Run locally

```bash
npm install
npm test        # rules engine tests
npm run dev     # web app on http://localhost:5173
npx ampx sandbox  # optional: personal Amplify backend (needs AWS credentials)
```

## Stack

- AWS Amplify Hosting (React single-page app)
- Amplify Auth with guest access (Amazon Cognito identity pool)
- Amplify Data with real-time subscriptions (AWS AppSync, Amazon DynamoDB)
- Amplify Functions (AWS Lambda) for signal collectors, rules and the drill runner (in progress)
- Amazon Bedrock for briefings and the fix agent (in progress)
- Sample service: [fire-drill-demo-shop](https://github.com/altestxyz/fire-drill-demo-shop)

## Running cost

To be measured and published before submission. Target: under one cent per
readiness check, and about $0.15 to $0.40 per live drill.

## Licence

MIT
