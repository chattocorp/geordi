# FDR-025: Pull requests as the contract between agents

**Status:** Planned
**Last reviewed:** 2026-12-07

## Overview

When an agent hands work to another in a worktree of its own, what it gets back is a pull request (FDR-024). This makes that pull request the contract between them. The parent briefs the child once; the child's work ends at a pull request; the parent hears how that pull request stands, not what the child said at the end of every turn. The person talks to the child directly, about its pull request, as with any workspace. This exists because turn-end reports filled a planner's conversation with its children's prose, and because a child the person couldn't simply write to made reviewing a stack, which now opens each child's workspace, a detour through the planner.

## Behavior

- **Briefing.** A parent starts a child with what to do and the branch to build on, as today (FDR-002). The child is told that its work ends at a pull request, that its supervisor follows that pull request, and that its replies are read by the person, not sent on.
- **What a parent hears of a child in its own worktree.** A short message when its pull request changes in a way the parent may act on:
  - it was opened;
  - its checks failed, or it conflicts with its base;
  - it is ready to merge;
  - it merged, or was closed.

  Each names the child and the pull request, in a line, and steers the parent like any report. Checks starting or passing on the way to ready say nothing.

- **What else still reaches the parent:** the child's questions, as today; its turn failing; and its turn ending with no pull request and nothing asked, which means it stopped short: then the parent gets its reply, as today.
- **Children without a pull request of their own** (a reviewer or helper sharing a worktree, or a child whose task is research) report the end of each turn with their reply, as today: their reply is their result.
- **`wait_for_agent` and `read_workspace` are unchanged.** A parent that wants a child's reasoning reads it.
- **The person talks to any workspace directly.** A child has the usual reply box, review comments go into it (FDR-023), and the workspace's actions (Fix checks, Resolve conflicts) work as anywhere. Its footer names its supervisor, with a link to it. The robot icon still marks an agent-started workspace. What the person says to a child, and what the child answers, is theirs: the parent isn't told, but hears of what it does to the pull request.
- **Merging stays the parent's or the person's.** A parent told that the bottom of its stack is ready to merge can merge it and tell the next layer, or leave it to the person.

## Design Decisions

### 1. The pull request is the report

**Decision:** A child in its own worktree reports through its pull request's state, not through its turn-end replies.
**Why:** A planner needs to know what to do next: start the next layer, unblock one, merge one. A pull request's state answers that in one line, the same answer the sidebar shows the person. A child's prose about how it got there costs the parent context and attention, and the parent can still read it when it wants.
**Tradeoff:** A parent learns less without asking. A child that misunderstood its task is noticed when its pull request is, not at the end of its first turn.

### 2. A child that stops short still reports

**Decision:** A child whose turn ends with no pull request and no question reports with its reply, as before.
**Why:** That is the one case the pull request can't speak for: the child gave up, finished something that needed no pull request, or is stuck without saying so. Silence there would leave a parent waiting forever.
**Tradeoff:** A child that ends turns on its way to a pull request (to wait on a long build, say) still reports those.

### 3. The person writes to any workspace

**Decision:** Every workspace has its reply box, children included. There is no "message supervisor" detour.
**Why:** Picking a pull request in the sidebar opens the child that has it (FDR-024). That is where the person reviews it, and the first thing they want there is to tell its agent what to change. The agent with the branch checked out is the one to do it; going through the planner adds a slower, lossier hop.
**Tradeoff:** Two voices may steer one agent. The parent sees the effect on the pull request, not what the person said.

### 4. Only what can be acted on is said

**Decision:** Of a pull request's changes, only those the parent can act on reach it: opened, failing or conflicting, ready, merged or closed.
**Why:** A report steers a working parent and wakes an idle one. Checks starting and passing would wake it for nothing.
**Tradeoff:** A parent waiting for checks to pass hears only once they all have.

## Related

- **ADRs:** ADR-004 (the agent API), ADR-010 (turns are the agent's), ADR-018 (upstream forges), ADR-019 (workspace supervision)
- **FDRs:** FDR-002 (agents starting agents; this changes what a parent is told, and the reply box of a child), FDR-023 (diff review), FDR-024 (goals with pull requests)

## Open Questions

- **The person's messages to a child.** Whether the parent should be told that the person spoke to its child, in a line, so that its plan doesn't fight theirs.
- **Changes requested.** Whether a review asking for changes is news for the parent, or only for the child.
- **Merging a stack.** Whether Geordi should merge a stack in order by itself once each layer is ready, instead of the parent doing it.
