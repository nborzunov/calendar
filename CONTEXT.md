# Week

## Purpose and scope

A planner for entries kept on a day or on a list.

## Current working state

Management documentation is on local branch `chore/project-management-setup`, unpublished. The application snapshot below describes the checkout before the management commit.

Before this setup, the checkout was on `main` at `76b1670`. The latest commit addresses the plus-button freeze and entry-field responsiveness. This is commit history, not a runtime verification. The pre-existing untracked `.DS_Store` is preserved. No application tests or builds were run for this documentation-only setup.

## Current phase and iteration

Current development phase: unconfirmed. Current management setup iteration: [Make project switching reliable](https://github.com/nborzunov/calendar/milestone/1); [iteration review](https://github.com/nborzunov/calendar/issues/9). Application iteration remains unconfirmed. GitHub CLI verified repository access on 2026-11-18; Projects inspection/configuration requires the missing project token scope. Existing application milestones and issues are preserved.

## Where to resume

Next issue: [Review the project handoff and choose the next development outcome](https://github.com/nborzunov/calendar/issues/8). Review the documentation PR and current working tree, then reconcile existing issues and roadmap before selecting application work. This issue can be reviewed now; board Ready status cannot yet be set because Projects scope is missing.

Relevant files: `packages/web/`, `packages/api/src/server.ts`, `packages/api/src/db.ts`, `packages/domain/`.

Unresolved questions: Which existing board/milestone is current, which issue should be Ready, and what is the owner-confirmed Active / Paused / Maintenance / Archived state?

## Important decisions

Keep the existing Entry / List / Archive vocabulary below. Local storage can use PGlite; `DATABASE_URL` selects PostgreSQL (`packages/api/src/server.ts`). Repository issues hold task checklists; this file is a handoff. See [management conventions](docs/project-management.md).

## Local run and checks

Install dependencies with `npm ci`. Run `npm run dev:api` and `npm run dev:web` in separate terminals. Check with `npm run typecheck`, `npm test`, and `npm run build`. Local API defaults to port 8787; development sign-in codes use the console unless mail is configured. Commands were read from repository files, not executed in this review.

## Deployment and infrastructure

[Railway project](https://railway.com/project/ad2eb1dd-460a-4825-aae6-6c8eb0e27d3e); [assigned website](https://calendar-production-c96c.up.railway.app). The service source is explicitly `nborzunov/calendar` on `main`, verified through Railway on 2026-11-18. Railway reports the latest deployment as SUCCESS (`d35f4b6d-ca6d-4d01-9eb5-a259a30e9446`, 2026-10-27). These establish source mapping, assigned domain, and reported deployment state; live page availability and application behavior were not verified (the web reader could not access the website).

## Last reviewed

2026-11-18 — GitHub CLI authenticates as nborzunov and reads this private repository. Open issues, labels, all milestones, default branch (main), and discussion setting (disabled) inspected. Management setup milestone and review created; application phase/state remain unconfirmed. Projects API returns INSUFFICIENT_SCOPES. No application tests/builds or live behavior checks run in this continuation. Railway evidence above is from the earlier review.

A planner for what you mean to do, kept on a day or on a list.

## Language

**Entry**:
A titled thing you can check off. It lives on a day or on a list.
_Avoid_: Line, task, to-do, item, reminder

**List**:
A named collection of entries that is not a day.
_Avoid_: Rail, inbox

**Archive**:
An entry or a list set aside. It leaves the week, and Settings can put it back.
_Avoid_: Delete, remove
