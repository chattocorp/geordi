# FDR-022: Workflows

**Status:** Planned

**Last reviewed:** 2026-12-01

## Overview

A repository can describe how work in it is done, as a workflow: a list of steps, each with a prompt for the agent and checks that say when the step is complete. A person starts the workflow in a workspace, and from then on its Workflow tab shows where the work stands, what was checked and how that went, and leads the agent from one step to the next.

## Behavior

- A repository's `.geordi.yml` may define one workflow: a flat list of steps. Each step has a title, a prompt, and any number of checks. A check is either a command, run in the worktree and passing when it exits with 0, or a built-in that asks how the work stands: pushed, nothing uncommitted, a pull request open, its checks green, mergeable, merged.
- When the repository defines a workflow, a workspace has a Workflow tab, first beside the conversation, before the Scratchpad. Until the workflow is started it shows the steps and a Start button. Nothing starts by itself.
- Start posts the first step's prompt into the conversation, as if the person had written it.
- The tab lists the steps, each one done, current or to do, with its checks and how each last went: passed, failed, running, or waiting (for something that is not the agent's to do, such as checks on the pull request). A failed check's output can be unfolded below it.
- The current step's checks run when the agent's turn ends, and again whenever the person asks (Check). Built-ins are checked again when the work's standing changes, so a step waiting for CI or for a merge shows it when the moment comes.
- Commands run in the background. Their output is kept in a terminal that is not shown, and a click on the check opens it in the dock, for those who want to look.
- Next Step posts the next step's prompt into the conversation. It is there whether or not the current step's checks passed: the person decides. A step passed by over a failing check is shown as such.
- After the last step the tab says the workflow is done, and the person is notified (FDR-008). A workflow can be stopped at any time, and a stopped or finished workflow started over.
- Agents are told that the workspace follows a workflow, which step it is on of how many, and that its checks run when their turn ends (`instructions.ts`).
- Commands in the workflow run only as a person has seen and agreed to them, like tasks (FDR-006), and in the agent's sandbox when the workspace has one (FDR-017).

## Design decisions

### 1. The person moves the workflow on

**Decision:** Checks run by themselves, but only the person's Next Step sends the agent on. No automatic mode yet.
**Why:** The simplest version that is useful, and it shows whether the checks say the right things before anything acts on them alone.
**Tradeoff:** Someone has to be there between steps. An automatic mode (advance when checks pass, send failures back) is the obvious next step.

### 2. The event log, not a file

**Decision:** The started workflow (a copy of the repository's definition at start), check results and every move are events (ADR-001). An earlier idea kept it in `.context/workflow.yml`.
**Why:** Progress has to be trustworthy: in a file the agent could mark its own step done. Events say who did what, which is also how changes to a workflow will be shown once agents may make them. A run outlives its worktree.
**Tradeoff:** The agent can't read the workflow from a file; it is told the step it is on, and the step's prompt reaches it as a message.

### 3. A copy per workspace

**Decision:** Starting copies the repository's workflow into the workspace. Later changes to `.geordi.yml` don't change a running workflow; starting over takes the new one.
**Why:** A workflow must not change under a running piece of work, and the copy is what agents will one day add to.
**Tradeoff:** A fix to the definition reaches running workspaces only when they start over.

### 4. Checks don't fill the dock

**Decision:** A check's command runs in a terminal that is opened only on request.
**Why:** Checks run after every turn; a tab for each would bury the dock. The terminal machinery (output kept by the daemon, ADR-003) is reused, not duplicated.
**Tradeoff:** A check's output is one click away, not in view.

### 5. A flat list

**Decision:** Steps follow one another; no nesting, branches or loops.
**Why:** Repeating a step until its checks pass is already a loop, and covers most of what's needed.
**Tradeoff:** Workflows with real structure wait for a later version.

## Related

- **ADRs:** ADR-001, ADR-003, ADR-005, ADR-010
- **FDRs:** FDR-001, FDR-006, FDR-008, FDR-017, FDR-021

## Open questions

- An automatic mode: advance on passing checks, send failures back to the agent, and stop after some number of failures in a row.
- Agents adding to their workspace's workflow (carefully, through MCP tools), with additions, changes and removals shown in the tab.
- Agents reading the workflow through MCP.
- Starting the workflow from the composer when a workspace is created; several named workflows per repository.
- Nested steps and loops.
