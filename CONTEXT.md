# Week

## Purpose and scope

A planner for entries kept on a day or on a list.

## Current working state

Owner-confirmed portfolio state: **Paused** (2026-11-18). Management documentation is published in an open draft PR; application main remains unchanged. [Project board](https://github.com/users/nborzunov/projects/8) has Backlog, Ready, In progress, Blocked, Done and a Phase field. Application phase remains unconfirmed. The application snapshot below describes the checkout before the management commit.

Before this setup, the checkout was on `main` at `76b1670`. The latest commit addresses the plus-button freeze and entry-field responsiveness. This is commit history, not a runtime verification. The pre-existing untracked `.DS_Store` is preserved. No application tests or builds were run for this documentation-only setup.

## Current phase and iteration

Current development phase: unconfirmed. Current management setup iteration: [Make project switching reliable](https://github.com/nborzunov/calendar/milestone/1); [iteration review](https://github.com/nborzunov/calendar/issues/9). Application iteration remains unconfirmed. GitHub CLI verified repository access on 2026-11-18; Projects access is verified; open issues were imported and the handoff-review issue is Ready. Auto-add (is:issue is:open), initial Backlog, and closed-to-Done workflows are enabled and behavior-verified on 2026-11-18; see [automation verification](https://github.com/nborzunov/calendar/issues/11). Existing application milestones and issues are preserved.

## Where to resume

Next issue: [Review the project handoff and choose the next development outcome](https://github.com/nborzunov/calendar/issues/8). Review the documentation PR and current working tree, then reconcile existing issues and roadmap before selecting application work. This issue is Ready on the linked project board. For Paused projects, this is the resume action when the owner restarts work.

Relevant files: `packages/web/`, `packages/api/src/server.ts`, `packages/api/src/db.ts`, `packages/domain/`.

Unresolved questions: Which application development phase and outcome iteration should follow the handoff review? Board automation is verified; evidence: [automation verification](https://github.com/nborzunov/calendar/issues/11).

## Important decisions

Keep the existing Entry / List / Archive vocabulary below. Local storage can use PGlite; `DATABASE_URL` selects PostgreSQL (`packages/api/src/server.ts`). Repository issues hold task checklists; this file is a handoff. See [management conventions](docs/project-management.md).

## Local run and checks

Install dependencies with `npm ci`. Run `npm run dev:api` and `npm run dev:web` in separate terminals. Check with `npm run typecheck`, `npm test`, and `npm run build`. Local API defaults to port 8787; development sign-in codes use the console unless mail is configured. Commands were read from repository files, not executed in this review.

## Deployment and infrastructure

[Railway project](https://railway.com/project/ad2eb1dd-460a-4825-aae6-6c8eb0e27d3e); [assigned website](https://calendar-production-c96c.up.railway.app). The service source is explicitly `nborzunov/calendar` on `main`, verified through Railway on 2026-11-18. Railway reports the latest deployment as SUCCESS (`d35f4b6d-ca6d-4d01-9eb5-a259a30e9446`, 2026-10-27). These establish source mapping, assigned domain, and reported deployment state; live page availability and application behavior were not verified (the web reader could not access the website).

## Last reviewed

2026-11-18 — GitHub CLI authenticates as nborzunov and reads this private repository. Open issues, labels, all milestones, default branch (main), and discussion setting (disabled) inspected. Management setup milestone and review created; application development phase remains unconfirmed. Projects access works, all open issues are imported, and the next handoff-review issue is Ready. Portfolio state is owner-confirmed above. Built-in auto-add, initial Backlog, and closed-to-Done are enabled and verified; evidence: [automation verification](https://github.com/nborzunov/calendar/issues/11). No application tests/builds or live behavior checks run in this continuation. Railway evidence above is from the earlier review.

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
