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
npm test          # rules engine, GitHub readers and API tests
npm run dev:api   # the /api server on :8787 (memory store, no AI)
npm run dev       # the page on http://localhost:5173, proxying /api
```

## How it is built

Built with AWS Amplify Gen 3, following the `aws-amplify` (v3) skill from the AWS Agent Toolkit.

| Part | Service | Real or simulated |
|---|---|---|
| Page and `/api` server | Amplify Gen 3 hosting with the Node.js adapter | Real |
| Shared roll call, GitHub snapshot, briefing cache, AI spend counter | Amplify Gen 3 backend (managed Postgres), reached as `service_role` with the deployment's own role, no keys | Real |
| Briefing and runbook check | Amazon Bedrock through an Amplify `bedrock` integration pinned to one model | Real |
| Tests on the exact commit, late changes, owners, runbook, security alerts, size, one-way migrations | GitHub API on the sample shop | Real |
| Incidents, on-call rota, error budget, other teams' releases | Seeded data behind the same signal shape | Simulated, labelled in the app |
| Keep-alive and refresh | GitHub Actions schedule | Real |

Gen 3 has no realtime subscriptions, so open pages poll `/api/room` every 3 seconds.

## Running cost

To be measured and published before submission. Target: under one cent per
readiness briefing (cached per signal state, capped at 200 AI calls a day, off
switch `AI_ENABLED=false`).

## Licence

MIT
