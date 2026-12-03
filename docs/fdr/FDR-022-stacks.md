# FDR-022: Stacks of pull requests

**Status:** Planned

**Last reviewed:** 2026-12-03

## Overview

A stack is a chain of pull requests that build on each other: the first one merges into the main branch, and each one after it merges into the one below. Geordi treats a stack as one thing. Each layer is a workspace with one branch and one pull request (FDR-001). The sidebar shows the stack as one framed group in fixed order. Geordi lands it from the bottom up, and keeps the layers above in step when one below changes. Stacks exist so that a large change can be reviewed in parts without anyone losing track of a part.

## Behavior

- **What a stack is.** Workspaces form a stack when each one's base is the branch of the one below it, and the bottom one's base is the main branch. Nobody declares a stack. It follows from where each workspace started, whoever started it: a person, the agent below, or a supervising agent.
- **Starting a layer.** A workspace with a pull request offers **Stack on top**. It starts a new workspace on top of this one, based on its branch. Agents do the same with `start_agent` and `base`. An agent never builds a second pull request in its own workspace by switching branches.
- **In the sidebar.** The sidebar lists top-level workspaces, and supervision lives in each workspace's Children panel (FDR-016). A stack is the exception: its layers belong in the sidebar, because each is work that has to land. The stack shows as one framed sheet under its repository:
  - A header row with the stack's name and how far it has landed, as a ring: landed layers filled, the rest open.
  - Its layers below the header, newest at the top, each on a rail that joins it to the layer it builds on, the way `git log --graph` draws branches. A dot marks each layer: filled in the merged colour once it has landed, open until then. A layer whose base is the main branch has nothing below it on the rail.
  - Each layer row has its own standing (checks, review, ready, merged) and its own actions, as any workspace row does.
- **A stack can fork.** Two layers may build on the same layer, say a billing page and member invitations both on top of the organization switcher. The rail then splits into a second lane at that layer, and each lane runs to the top of its own branch. Each lane can be landed or reviewed apart from the other, once the layers they share have landed. When the shared layer lands, each lane builds on the main branch directly, and the stack becomes two stacks.
- **Order is fixed.** Layers can't be dragged or reordered: the rail is what builds on what.
- **The stack's name** is the title of the workspace the stack started from, unless someone names the stack.
- **Landing a stack.** When the bottom layer can be merged, the stack offers **Land stack**. Geordi then lands every layer without an agent:
  - It merges the bottom pull request. In a stack that forks, it lands the shared layers first, then one lane, the one picked or the one whose next layer is ready.
  - It retargets the next one to the main branch.
  - It waits for that one's checks, and merges it in turn.
  - It uses auto-merge where the forge offers it.
  - It stops and says why at the first layer that can't go (failing checks, review requested, conflicts). That layer's own actions take it from there.
- **Restacking.** When a layer below changes, every layer above is offered **Sync**: new commits, or the layer below being squashed into the main branch. Where git can restack alone (nothing uncommitted, no agent at work, no conflicts), Geordi does it itself. That includes dropping commits that were squashed below. Otherwise the layer's agent is asked to do it, as Sync does today (FDR-003).
- **A layer merged into the one below** stands as merged into its parent layer, and that counts as done for that layer. A workspace whose pull request was merged into a branch other than its own base stands as **Merged into `<branch>`**, not merged (FDR-003).
- **Archiving.** Archiving one layer while layers above it are still open warns that they build on it. Once every layer has landed, the stack is archived as a whole.
- **Open work below a parent.** Children no longer show in the sidebar, so a workspace's row also says when work under it is still open: "2 pull requests open below". Its own pull request having merged does not make it look done while its children's haven't.

## Design decisions

### 1. Derived from bases, not stored

**Decision:** A stack is worked out from each workspace's base and branch. No stack is recorded.
**Why:** A workspace's base is already recorded (`workspace.created`, `workspace.based`), and its branch is reported by the daemon. A second record of the same thing could disagree with them. Deriving it also makes a stack exist however it was made, by a person or by any agent (ADR-001).
**Tradeoff:** A stack can't be named or ordered apart from its branches. Naming it is the one thing worth recording, as an event on the stack's first workspace.

### 2. A frame, not nesting

**Decision:** A stack is drawn as a flat, framed group, not as a branch of the delegation tree.
**Why:** The delegation tree says who supervises whom; a stack says what builds on what. These often differ: a supervisor may start every layer itself. Nesting would also make a deep stack unreadable, and nesting is capped at three levels.
**Tradeoff:** A layer can appear in the sidebar's stack frame and also in a supervisor's Children panel. Both views point to the same workspace.

### 3. In the sidebar, unlike other children

**Decision:** The sidebar shows top-level workspaces, plus every layer of a stack.
**Why:** The sidebar is where work that has to land is seen. Stacked layers are exactly that, and hiding them is how a stack's lower pull requests were once left open and forgotten.
**Tradeoff:** The rule for what is in the sidebar has one exception, which has to be explained.

### 4. Geordi lands the stack itself

**Decision:** Landing and restacking are done by Geordi, through the forge and git, without an agent turn, wherever no judgement is needed.
**Why:** Merging in order and retargeting are mechanical, and doing them by hand is where stacks go wrong. Agents are only needed for conflicts.
**Tradeoff:** Geordi merges several pull requests from one click. It stops at the first one that isn't ready, and merges only what is at the commit the workspace has, as Merge PR does (FDR-003).

### 5. A graph, not numbers

**Decision:** Layers are joined by a rail with lanes, as Git's graph draws them, rather than numbered.
**Why:** Numbers only fit a straight line, and a stack can fork. Developers already read Git's graph, and a dot on a rail also shows what has landed without another sign. The rail is a thin line in the muted colour, so it doesn’t add noise. It is drawn as one line over the whole stack, not row by row, so it has no seams.
**Tradeoff:** A stack that forks more than a few times needs more lanes than the sidebar has room for. Past two lanes, a lane's rows can fold under the layer it forks from.

### 6. One branch per workspace

**Decision:** Every layer is its own workspace (FDR-001). There is no way to keep several pull requests in one workspace.
**Why:** It keeps each workspace's pull request pane, standing and actions simple. The stack is the view of several pull requests, so no workspace has to be.
**Tradeoff:** A stack of five is five workspaces, and so five worktrees on disk.

## Related

- **ADRs:** ADR-001 (event sourcing), ADR-003 (live channels), ADR-018 (upstream forges)
- **FDRs:** FDR-001 (workspaces), FDR-003 (workspace actions), FDR-016 (workspace navigation and delegation)

## Open questions

- **Who supervises a layer** that a person started with Stack on top: nobody, or the layer below?
- **A layer from another repository** can't be stacked; that needs no design, but the action should say why it isn't offered.
