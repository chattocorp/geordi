# FDR-002: Agents starting and supervising agents

**Status:** Active
**Last reviewed:** 2026-12-26

## Overview

An agent working in a workspace can start further agents, give them tasks, wait for them, read what they produced and stop them. This lets one agent act as a lead that splits up work, delegates and integrates, while people see at a glance who is controlling what.

## Behavior

- An agent can start another agent (of the same kind as itself, or another). The new agent is a workspace of its own, with its own conversation, and works in one of two places, as the parent decides each time:
  - **Its own worktree:** a new worktree and branch for parallel work, branched from the repository’s base (in the parent's repository, or another accessible one it selects), or from a branch the parent names (`base`), such as its own to build on its committed work.
  - **A shared worktree:** the parent can share its own directory or start a reviewer in its own worktree or in that of any of its descendants. A tool call with a parameter the tool does not know is refused. The reviewer sees uncommitted files and reports to the agent that started it.
- The parent can message a child, wait until it has finished its turn, read its latest reply, stop it, and archive it once it is done with it (after merging its branch, say). Archiving on an agent's behalf never discards uncommitted work. Children can start children of their own, up to a limit.
- A supervisor can change the model and effort of an agent it supervises with a message (`send_message`), as the person can with the workspace's picker. The agent keeps its conversation and worktree; the change applies from its next turn, so that message waits for it rather than steering. An effort the new model doesn't offer is dropped.
- A report from a child can arrive at any moment, so it must not take the conversation away from the person: the instructions of a workspace that delegates say to answer the person first and mention a report briefly, and to keep a turn a report started short. Reports keep steering and waking the parent, as background results do in agent CLIs.
- Messages within a delegation steer the current turn so the recipient can use new information before it finishes. The sender can explicitly queue a follow-up for the next turn. Providers without live steering queue messages automatically (ADR-010). Incoming agent messages appear in left-aligned tinted bubbles. The sender’s workspace name links to its conversation. Messages from a child start collapsed so the parent’s summary stays in view. Consecutive messages from the same child share one row. The bubble shows the sending agent and the model and effort selected for its turn. A folded row shows these details and the outcome of the latest message. Expand the row to read the exchange in order or open the child workspace.
- When a child needs a decision on its parent's task, it asks once and waits in the same turn. A waiting parent gets the form immediately. Otherwise the parent is told when free, with the request itself, so that it can decide without looking it up. The parent can answer or pass the original form to the person in its own workspace. Each forwarded form names the child. The parent can still answer a forwarded form, so that a person who replies in the parent's chat instead is relayed. The answer goes directly to that child, including after a reconnect. Withdrawing or answering one request removes only that form.
- When a child ends a turn (completed or failed), its parent is told in a message from the child with its reply: the last message of that turn, which is its answer (the last 4000 characters of it, since an answer ends with its conclusion; what it said on the way is in its transcript), unless the parent is waiting for it with `wait_for_agent` at that moment. The report steers a working parent where the provider supports it. An idle parent starts a turn unless its messages are held after a failure. So a parent hands off work and ends its turn, without polling, and can't forget a child that finished. The parent is not told of a turn that was cut off from outside (FDR-001). It hears how the turn ends once the person has resumed it. A failed teammate in Team Chat is reported to the lead (FDR-029).
- The parent can give the new agent's workspace a name when it starts it; otherwise the child names itself, like any workspace.
- Agents can find, read and wait on any workspace in the installation, in any repository, archived conversations included. A repository agent can message only its own descendants and its parent, never another agent: work stays in the tree that was asked for it, and an agent can't set the person's other agents to work. A message to an idle agent starts a turn. A repository agent can stop and archive its own descendants.
- People can give an MCP client outside Geordi a named token in Settings (FDR-005), for the repositories they choose; it sees nothing of the others, nor of repositories added later. Such a client can start agents in those repositories, each a workspace of its own, as a person would start it, and supervise them like a parent. Messages to other busy agents wait for their current turn to end. Its messages are marked with its name.
- When a task needs a pull request in another repository the agent can access in Geordi, the agent delegates the changes and pull request to a child workspace in that repository, without asking for permission first. Merging, deploying and other decisions stay with the person. The repository's lead agent takes the task there, unless the parent chooses another agent or model (FDR-026). It links to the workspace so the person can review the diff, follow the checks and continue the conversation there. If the agent cannot start the workspace, it asks its supervisor or the person to arrange one.
- Work from a child with its own worktree is merged in the repository where the child worked. Geordi does not merge on its own.
- The sidebar groups workspaces by repository (FDR-016). A delegated workspace appears under its supervisor, including when it works in another repository. Archiving the last workspace in a group removes its heading.
- A child workspace shows changes against the branch it started from, like any workspace (FDR-001), until it has a pull request.
- An agent working in another workspace's directory is shown in that workspace, not beside it: as a conversation of its own next to the workspace's (a tab with its name, which turns while it works), and not in the sidebar or among the workspaces started. The workspace shows as working while any of its agents is. A link to such an agent leads to its conversation there. Closing the tab of one that is not working archives it. Once the workspace it worked in is archived, it stands for itself.
- People can add an agent to a workspace too: the "+" beside its conversations opens a new one, begun as a workspace is, by writing what to do and choosing who does it and how. The agent is there once that is sent, working in the same directory. It belongs to the workspace like one an agent started there, and goes when the workspace is archived.
- While a workspace started by an agent has an active supervisor, a robot icon marks it in the sidebar or conversation tab, and a line above its reply box names the supervisor, with a link to its conversation. The person writes to the agent directly, as in any conversation: the reply box is always there.
- Limits on nesting depth and on the number of children running at once stop runaway delegation; hitting one is reported to the calling agent as an error it can act on. Between members of a team, a message at the limit of running agents waits instead (FDR-029).
- Archiving follows the whole current subtree, in every repository, and includes agents sharing each affected worktree (FDR-016).
- A worktree that several workspaces work in is only removed once the last of them is archived.

## Design Decisions

### 1. Both sharing and isolating are first-class

**Decision:** A child is always a workspace of its own; the parent chooses a new worktree or a shared one for each task.
**Why:** Reviewing needs the parent's uncommitted files, parallel implementation needs isolation. Neither default fits both.
**Tradeoff:** Agents sharing a worktree can step on each other's edits, and the lead has to choose well.

### 2. A child starts from the repository’s base unless told otherwise

**Decision:** A child starts from the repository’s base, like a workspace a person starts, unless the parent names another branch (`base`), its own for instance. That branch is the child's one base. The parent coordinates integration in each repository.
**Why:** Most children make pull requests of their own against the main line; a lead that wants a child to build on its work says so. Earlier, children always started from the parent's branch: a lead on a prototype branch handed its children that prototype, and they had to undo it by hand.
**Tradeoff:** A child that builds on its parent sees only what the parent has committed, and only when the parent asks for it.

### 3. Parentage is recorded, not declared

**Decision:** A child's supervisor is the agent that delegated the work. Historical sidebar moves can set the supervisor for existing workspaces (ADR-019).
**Why:** See ADR-004. The tree in the sidebar must be trustworthy: an agent's reach comes from what it was given, never from what it says.
**Tradeoff:** A lead can't hand a child to a peer by itself.

### 4. The sidebar groups current workspaces by repository

**Decision:** Show a repository heading while it has a workspace in the sidebar. Each tree is listed under its root's repository (FDR-016).
**Why:** Each heading helps the person find current work in that repository, and a tree is one piece of work.
**Tradeoff:** To start work in an empty repository, the person selects it from New workspace.

## Gates

- Nesting depth limit (3 by default) and concurrent-children limit per agent (5 by default), both set by the person running the forge. A depth limit of 0 turns the feature off.

## Related

- **ADRs:** ADR-001, ADR-002, ADR-004, ADR-010
- **FDRs:** FDR-001, FDR-003, FDR-016

## Open Questions

- Budgets (tokens, time) per subtree rather than only counts.
