# Release Fire Drill

**Should this release ship? Read the real evidence, then rehearse the 2 a.m. incident before it happens.**

Release Fire Drill is a release-readiness room built on AWS Amplify Gen 3. Fixed rules read 18 signals and decide
**GO**, **HOLD** or **CAN'T TELL**, with every reason linked to its evidence. Then a **fire drill** breaks a practice
copy of the release on purpose, lets a real Amazon CloudWatch alarm fire, pages on-call in Slack through Amazon SNS and
AWS Step Functions, and times every link of the incident chain: alarm, page, owner, runbook, rollback, fix.

Entry for the AWS Amplify Your Ideas competition, category **#workplace-efficiency**.

- **Live app:** https://preview-k433--release-fire-drill.amplify.app (final link to be confirmed before judging)
- **How it works**, in the app: the "How it works" tab, or `/#how-it-works`
- **Demo video:** link added at submission

## The story in one paragraph

Checkout 4.2 adds refunds, and it's 3:40 pm on a Friday before a holiday. The first six drills all said HOLD for the same
reason: the alarm fired and on-call answered, but the checkout runbook never mentioned refunds. Claude drafted the fix
([demo shop PR #1](https://github.com/altestxyz/fire-drill-demo-shop/pull/1): a refunds pause switch and a runbook section,
8 of 8 tests passing), a person merged it, and the next drill was the first GO. Every drill is saved and listed in the app.

## What is real and what is simulated

| Part | AWS service or source | Status |
|---|---|---|
| Page and `/api` server | Amplify Gen 3 hosting, Node.js adapter (Hono) | Real |
| Room state, drills, reports, sign-offs, AI cache | Amplify Gen 3 managed Postgres, row-level security, server-only | Real |
| Tests on the exact commit, late changes, CODEOWNERS, runbook, rollback, Dependabot, size, migrations, last release | GitHub API on the [sample shop](https://github.com/altestxyz/fire-drill-demo-shop) | Real |
| Outside services | GitHub and Slack public status pages | Real |
| Drill alarm | CloudWatch custom metric `FireDrill/RefundErrors` and alarm `fire-drill-refund-errors` | Real |
| Paging | Alarm action to SNS, SNS to the app, Step Functions waits for the Slack "I'm on it" tap with a task token | Real |
| Weekly drill | EventBridge Scheduler, Fridays 3 pm Pacific, starts a Step Functions run that drives the drill | Real |
| Verdict alerts and dashboard | SNS e-mail topic; CloudWatch dashboard | Real |
| Judge sign-in | Amazon Cognito (Lite) | Real |
| AI briefing and fix agent | Amazon Bedrock (Nova Micro) is wired in; the account's Bedrock quota is still zero, so Claude ran both steps on the same inputs and the app labels them | Pending quota |
| Incidents, error budget, on-call rota, people away, release calendar | Seeded data behind the same signal shape | Simulated, labelled in the app |

Every AWS piece is optional in the code: if it is missing or fails, the app does the step itself and says so in the drill.

## How the verdict is decided

1. Any red on a stop-the-line signal means HOLD.
2. Any grey on a stop-the-line signal means CAN'T TELL. It never guesses GO.
3. Any other red, or three or more ambers, means HOLD. Small risks stack.
4. Otherwise GO, with the ambers listed to watch.

The same rules are re-run for every hour of the next seven days to find the next safe time. AI only explains: every AI
sentence must cite a signal id in brackets, or it is removed. Code: [`src/engine`](src/engine).

## Running cost

$0 a month at demo traffic: Amplify Basic plus free-tier CloudWatch (1 alarm, 1 metric, 1 dashboard), SNS (2 topics),
Step Functions (about 175 transitions per weekly run, 4,000 free a month), EventBridge Scheduler and Cognito Lite.
With Bedrock live, a briefing on Nova Micro is about 700 tokens (about $0.00005); briefings are cached per signal state
and capped at 200 a day (`MAX_AI_CALLS_PER_DAY`), with an off switch (`AI_ENABLED=false`).

## Built with the AWS Agent Toolkit

Built with Claude Code using the `aws-amplify` (v3) skill from the AWS Agent Toolkit. The skill's install output and the
log of it being used to set up and deploy the Gen 3 backend are in [`skill-proof/`](skill-proof).

## Run locally

```bash
npm ci
npm test          # 70 tests: rules, GitHub readers, drill, SNS signatures, API
npm run dev:api   # the /api server on :8787 (memory store, built-in alarm rule, no AI)
npm run dev       # the page on http://localhost:5173, proxying /api
```

AWS setup notes for each service are in [`infra/`](infra).

## Licence

MIT
