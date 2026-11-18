# Project management

## Tasks and board

Repository issues are the source of truth. Use one GitHub Project for this repository with Status columns **Backlog → Ready → In progress → Blocked → Done**. Inspect and reuse an existing useful board before creating one. Import existing open issues without duplicating items. Configure the project's auto-add workflow for this repository's issues and the closed-issue workflow to set Status to Done; verify both with an actual issue after access is restored. These are required settings, not settings installed by this document.

Backlog holds uncommitted work. Ready means a clear outcome and acceptance criteria with no unresolved blocker. In progress means work is underway. Blocked must name the dependency or missing decision in the issue. Done means the issue is closed with results and verification recorded; explain abandoned work when closing it. Preserve existing triage labels: they describe routing and readiness, while the project Status field describes workflow.

Use `.github/ISSUE_TEMPLATE/task.yml` for new tasks. Existing issues should be improved in place after reading their body and discussion. Link parent specs, dependencies, validation evidence, and the outcome-based milestone. Keep task checklists in GitHub; CONTEXT.md holds links and a brief handoff.

## Phase and iteration

Phase is a broad development stage, independent of board Status and iteration. Reuse an existing Phase field and established stage names. For a repository with no convention, use Discovery, Foundation, Build, Validation, and Maintenance; add stages only when they describe a meaningful distinction. Do not assign a project's current phase without evidence.

An iteration is a repository milestone named for a demonstrable outcome. Reuse an applicable open milestone; do not create date-based sprints or mandatory due dates. Its description records a goal, completion criteria, and a link to the iteration review issue. Tasks belong to the milestone; Phase is set on project items.

Create the review with `.github/ISSUE_TEMPLATE/iteration-review.yml`. At the end, record actual results, checks, decisions, and carryover issue links, including why unfinished work moves. Close the milestone only after reviewing its completion criteria and recording the result. Carryover retains its existing issue identity.

## CONTEXT.md and switching

Keep purpose/scope, observed working state, current phase and milestone URLs, next issue and relevant files, unresolved questions, decisions/reasons, run/test commands, verified infrastructure links, and last-reviewed date. Distinguish static inspection, existing documentation claims, checks actually run, and untested changes. Preserve the domain glossary.

Before pausing, record what changed, unresolved questions, and the next concrete action; leave one issue Ready. When resuming, read CONTEXT.md and open the linked next issue. If GitHub access is blocked, state the limitation and local next action explicitly.

Do not commit unrelated edits. Management commits must stage only the files reviewed for that change. Pushing to an auto-deploy branch can trigger a deployment, so publishing must respect the request's deployment constraints.
