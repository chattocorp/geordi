---
data:
  priority: normal
  status: todo
  type: feature
id: nxrt2
title: 'Workflows: steps with prompts and checks (FDR-022)'
---
First version of workflows, as designed in FDR-022.

## Acceptance criteria

- `.geordi.yml` can define one `workflow`: a flat list of steps (title, prompt, checks). A check is a command or a built-in (pushed, clean, pr-open, checks-green, mergeable, merged). Described in `CONFIG_SETTINGS`, parsed in `parseConfig`.
- Started workflow, check results and moves are events (copy of the definition at start; `actor` on every move).
- Workflow tab, first beside the conversation, when the repository defines a workflow: Start, steps with their state, checks with their last result and foldable failure output, Check, Next Step, Stop / Start over.
- Start and Next Step post the step's prompt into the conversation.
- Checks of the current step run at turn end and on Check. Commands run in the daemon, in a terminal that is not shown; a click opens it in the dock. Built-ins follow standings.
- Commands go through approvals (FDR-006) and the sandbox when the workspace has one (FDR-017).
- `instructions.ts` tells the agent it is on step n of m.
- Done: tab says so, notification (FDR-008).
- Survives a forge restart, including mid-check.

## Out of scope

Auto mode, agent edits to the workflow, MCP tools, nesting and loops.