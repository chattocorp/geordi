---
data:
  priority: normal
  status: in_progress
  type: feature
id: nxrt2
title: 'Workflows: steps with prompts and checks (FDR-022)'
---
First version of workflows, as designed in FDR-022. In review: https://github.com/chattocorp/geordi/pull/594

## Acceptance criteria

- [x] `.geordi.yml` can define one `workflow`: a flat list of steps (title, prompt, checks). A check is a command (with an optional `name`) or a built-in (pushed, clean, pr-open, checks-green, mergeable, merged). Described in `CONFIG_SETTINGS`, parsed in `parseConfig`.
- [x] Started workflow, check results and moves are events (copy of the definition at start; `actor` on every move).
- [x] Workflow tab, first beside the conversation (and in front when it appears), when the repository defines a workflow: a lean list of steps that open on a click; Start, Check, Next step / Finish, Stop / Start over as icon buttons in its header; checks with their last result and foldable failure output.
- [x] Start and Next step post the step's prompt into the conversation.
- [x] Checks of the current step run at turn end and on Check. Commands run in the daemon, in a terminal that is not shown; a click opens it in the dock. Built-ins follow standings.
- [x] Commands go through approvals (FDR-006).
- [ ] …and the sandbox when the workspace has one (FDR-017): not done, an open question in FDR-022.
- [x] `instructions.ts` tells the agent it is on step n of m.
- [x] Done: the tab says so.
- [ ] Notification (FDR-008): not done, an open question in FDR-022.
- [x] Survives a forge restart (tested live); a check's ending reported by a reconnecting daemon is recorded.

## Out of scope

Auto mode, agent edits to the workflow, MCP tools, nesting and loops.