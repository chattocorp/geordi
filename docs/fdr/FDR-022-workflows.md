# FDR-022: Workflows

**Status:** Experimental

**Last reviewed:** 2026-12-01

## Overview

A repository can describe how work in it is done, as a workflow: a list of steps, each with a prompt for the agent and checks that say when the step is complete. A person starts the workflow in a workspace, and from then on its Workflow tab shows where the work stands, what was checked and how that went, and leads the agent from one step to the next.

## Behavior

- A repository's `.geordi.yml` may define one workflow: a flat list of steps. Each step has a title, a prompt (what the agent is told), a message (what the person is told, in the conversation; never sent to the agent), at least one of the two, and any number of checks. A check is either a command, run in the worktree and passing when it exits with 0 (shown by its name where it has one, otherwise as the command), or a built-in that asks how the work stands: pushed, nothing uncommitted, a pull request open, its checks green, mergeable, merged. One built-in is a human gate: `approved` passes once a person approves the step, with the Approve button in its row.
- When the repository defines a workflow, a workspace has a Workflow tab, first beside the conversation, before the Scratchpad. Until the workflow is started it shows the steps and a Start button, which starts it in auto mode. Nothing starts by itself.
- Start posts the first step's prompt into the conversation, as if the person had written it.
- A step's message is shown in the conversation as a card from the workflow, once: when the agent's first turn on the step has ended, or at once in a step without a prompt (one that is the person's alone, such as a review). The agent never sees it.
- Whatever is newly said in the conversation (a prompt auto mode sends, a step's message) brings the conversation to its end, as the person's own messages do.
- The tab is a lean list of the steps, one line each: done, current or to do, the current one with how its checks stand as a whole. A click on a step opens it, to show its prompt and its checks, each with how it last went: passed, failed, running, or waiting (for something that is not the agent's to do, such as checks on the pull request). A failed check's output can be unfolded below it.
- The current step's commands run when the agent's turn ends, and again whenever the person asks (Check). Built-ins are never run: they show how the work stands right now (the same answer as the sidebar and the Changes tab), so a step waiting for CI or for a merge shows it when the moment comes.
- Commands run in the workspace's directory with its base in `GEORDI_BASE_REF` and `GEORDI_BASE_SHA` (the agent has them too), so that a check diffs against what the person sees the changes against.
- Commands run in the background, in terminals that are not shown. A failed command shows the end of its output, unfolded under it; the button beside a command opens its terminal in the dock.
- Next Step posts the next step's prompt into the conversation. It is there whether or not the current step's checks passed: the person decides. A step passed by over a failing check is shown as such.
- Auto mode, which a workflow starts in, moves the workflow on by itself; the person can pause it (to hold the agent at a step) and resume it, with the button in the tab's header. Once the agent's turn has ended and the current step's checks have all said how they stand, it posts the next step's prompt if they passed, and if one failed, sends the agent what failed (with the end of each failed command's output). While something is still to come (CI, a review, a look at the pull request that is under way), it waits, and looks again when the work's standing changes. After three failed tries on one step it hands the step to the person: the tab says why ("needs you"), the step gets an Approve button, and the person is notified ("Workflow needs you"). Approving goes on past the step; writing to the agent has it try again, and once that turn is through, auto mode goes on by itself (a turn the agent began of its own accord doesn't count). A turn that fails by itself (not stopped by the person: a provider error, a crash, a turn lost while the daemon was away) hands the step to the person at once, the same way: agent CLIs retry what is worth retrying themselves. At a human gate it waits for the person like it waits for CI, and goes on once they approve. Agents in auto mode are told not to ask questions, but to decide for themselves and say what they decided: a person comes in at the gates the workflow has, not whenever an agent wants (a question asked anyway still reaches them). It acts only after a turn that completed, with nothing waiting to be sent: never in the middle of the agent's work, nor after the person stopped it. Turned on while the agent is done, it runs the step's commands afresh and acts on what they say.
- The person is notified (FDR-008) when a step waits for their approval and when the workflow finishes; in auto mode, not of each step in between.
- After the last step (Finish) the tab says the workflow is done. A workflow can be stopped at any time, and a stopped or finished workflow started over.
- Agents are told the current step's checks as its definition of done: to run the commands themselves before they end their turn, and never to weaken a check (change what it runs, skip or delete tests) to make it pass. Geordi's own run at the end of the turn is what counts.
- Agents are told that the workspace follows a workflow, which step it is on of how many, that its checks run when their turn ends, and, in auto mode, that Geordi moves on by itself (`instructions.ts`).
- Start shows the workflow's commands that nobody has agreed to yet, as tasks do (FDR-006). A command runs only once a person has agreed to it in the repository; one that nobody has fails, and says why. Like tasks, commands run in the person's own shell, outside the agent's sandbox.

## Design decisions

### 1. A workflow runs by itself

**Decision:** Start starts the workflow in auto mode: it moves on when the checks pass, and sends failures back, up to three times per step. The person can pause it and go on by hand (Next step), and approves where the workflow asks them to.
**Why:** A workflow is there so that nobody has to lead the agent from step to step; where a person's judgement is wanted, the workflow says so with an approval. One way to start beats a choice nobody needs. The limit keeps an agent that can't get a step right from going round in circles.
**Tradeoff:** The failure reports are posted as the person's messages. Checks that say the wrong thing act unwatched, until someone looks.

### 2. The event log, not a file

**Decision:** The started workflow (a copy of the repository's definition at start), check results and every move are events (ADR-001). An earlier idea kept it in `.context/workflow.yml`.
**Why:** Progress has to be trustworthy: in a file the agent could mark its own step done. Events say who did what, which is also how changes to a workflow will be shown once agents may make them. A run outlives its worktree.
**Tradeoff:** The agent can't read the workflow from a file; it is told the step it is on, and the step's prompt reaches it as a message.

### 3. A copy per workspace

**Decision:** Starting copies the repository's workflow into the workspace. Later changes to `.geordi.yml` don't change a running workflow; starting over takes the new one.
**Why:** A workflow must not change under a running piece of work, and the copy is what agents will one day add to.
**Tradeoff:** A fix to the definition reaches running workspaces only when they start over.

### 4. Built-ins are live, commands are recorded, the forge decides

**Decision:** A command's result is an event; a built-in's is never stored, only read from how the work stands now (`standings`). The forge works out how every check stands and sends that with the workspace's view; pages show it and decide nothing.
**Why:** Upstream state is live data (ADR-006): CI and reviews change without the agent. Reading it live means a waiting step needs no polling of its own. Auto mode acts without anyone looking, so the answer has to be the forge's. Until the forge has answered about the branch at all, the pull request's built-ins are not checked yet, not failed.
**Tradeoff:** The history shows when commands passed, not when the pull request did.

### 5. Human gates are where the workflow says, not where the agent asks

**Decision:** A step that needs a person has an `approved` check; in auto mode, agents are told not to ask questions.
**Why:** Auto mode is for running unattended between the points where a person's judgement is wanted. Those points belong in the workflow, where the repository decides them once, not in whatever an agent happens to be unsure of.
**Tradeoff:** An agent that should have asked decides instead, and only says so afterwards.

### 6. Checks don't fill the dock

**Decision:** A check's command runs in a terminal that is opened only on request.
**Why:** Checks run after every turn; a tab for each would bury the dock. The terminal machinery (output kept by the daemon, ADR-003) is reused, not duplicated.
**Tradeoff:** A check's output is one click away, not in view.

### 7. A flat list

**Decision:** Steps follow one another; no nesting, branches or loops.
**Why:** Repeating a step until its checks pass is already a loop, and covers most of what's needed.
**Tradeoff:** Workflows with real structure wait for a later version.

## Related

- **ADRs:** ADR-001, ADR-003, ADR-005, ADR-006, ADR-010
- **FDRs:** FDR-001, FDR-006, FDR-008, FDR-017, FDR-021

## Open questions

- Agents adding to their workspace's workflow (carefully, through MCP tools), with additions, changes and removals shown in the tab.
- Agents reading the workflow through MCP.
- Starting the workflow from the composer when a workspace is created; several named workflows per repository.
- Nested steps and loops.
- Running check commands in the agent's sandbox (FDR-017), where the workspace has one.
- A notification of its own when auto mode gives up (it tells as the agent's turn ending does, for now).
