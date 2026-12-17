# Agent Toolkit proof

The hackathon asks for proof that the Amplify skill was installed in the AWS Agent Toolkit and used to build the app.
This folder has both.

## Installed

- `agent-toolkit-install.png`: the AWS Agent Toolkit installing the `aws-amplify` (v3) skill for Claude Code, then
  listing it as installed.

## Used to build the app

- [`CLAUDE.md`](../CLAUDE.md) at the root of this repo tells the coding agent to follow the `aws-amplify` skill for all
  Amplify work: Gen 3 (`amplify.jsonc`, `aws amplifygen3`), schema changes as new files in `migrations/`, no
  realtime or cron functions, and no environments per drill.
- `gen3-setup-log.txt`: the commands and outputs from Claude Code, following that skill, setting up and deploying
  the Amplify Gen 3 preview environment and its AWS services. Look for `aws amplifygen3` deploys, the migrations
  applied in `migrations/`, and the `/health` checks after each deploy. Line 30 shows the agent holding a step
  under the skill's rule for a first install of a cloned repo.
- The app itself follows the skill's Gen 3 layout: [`amplify.jsonc`](../amplify.jsonc), [`migrations/`](../migrations)
  and the `/api` server in [`server/`](../server).

Account, user and sign-in identifiers are redacted in the log, and the log ends on December 11, 2026, before later
testing.
