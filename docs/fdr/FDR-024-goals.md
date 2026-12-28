# FDR-024: Goals with pull requests

**Status:** Active
**Last reviewed:** 2026-12-14

## Overview

The sidebar lists **goals**, each with the pull requests made for it. A goal is what a person asked for: "Forum rooms", "Event Log → Audit Log". Agents are how it gets done. What a person looks at, reviews and merges are pull requests, so under a goal the sidebar shows those. One rule keeps this simple: **a workspace works on one branch, and has at most that branch's pull request.** Work that needs several pull requests, such as a stack, is several workspaces under one goal. Every row is then a workspace, and every workspace is true to the branch it is on: its terminals, tasks, changes and pull request all say the same thing.

## Behavior

- **A goal is a root workspace.** Every workspace a person starts is a goal. Its conversation is where the goal is planned and steered, and the goal is named after it (FDR-001).
- **One branch per workspace.** A workspace's worktree is on its own branch. Its pull request is that branch's, and there is no other. The pull request pane shows that one pull request; Changes compares the branch with its base and can show its pull request's diff from the forge, also after merge (FDR-023).
- **A stack is a goal with several workspaces.** Each layer is a workspace of its own, started from the branch of the layer below. Every turn tells the agent so: keep to this workspace's branch; for a further pull request, start a workspace for it.
- **Under a goal, a row is a workspace**, never an agent working alongside another: each workspace below the goal with a worktree of its own, not archived, however deep the agent that started it. Who started whom isn't shown in the sidebar. It stays visible inside the goal.
  - Every row shows the workspace's title, beside the picture of the repository its worktree is in.
  - A workspace with a pull request shows its number as a pill at the row's end, before how the row stands.
  - One without is a **draft**: no pill. When the pull request opens, its pill appears.
  - The goal's own pull request is on the goal's row in the same way.
- **Picking a row** opens its workspace; **picking its pull request's number** opens it at the pull request. **Picking the goal row** opens the root workspace. What can be done next (merging, say) is offered on the row it is about.
- **Agents show as activity on their row**: the Spinner while the workspace works, also while an agent sharing its worktree (a reviewer) or any other member of its team does. An agent waiting for an answer is not at work. If others still are, the row shows the Spinner beside the question.
- **A row's standing** is its workspace's: how its branch and pull request stand, said at the row's end, once.
- **Stacks** appear in merge order. A thin rail connects each pull request to the one it builds on, including a goal’s own pull request. When several pull requests share a base, the oldest comes first, followed by everything that builds on it, then the next sibling and its branch. The rail forks at their shared base. The goal stays at the top even when its own pull request depends on a workspace below it. An outer line connects the goal to that base. Hover over a workspace or focus it with the keyboard to highlight the path back to the pull requests it depends on. The path uses the normal text colour. Other branches stay muted. Screen readers announce the base pull request number on the workspace link. When the forge moves a pull request’s base to `main`, the link to its former base disappears.
- **Order under a goal:** merged pull requests that build on nothing here come first, as they landed; then the stacks; then the other pull requests, newest first; then the drafts.
- **A goal row with a pull request of its own stands as that pull request does**, like any row. **One without sums up what is under it**: how many of its pull requests have merged ("1 of 3 merged"; a closed one doesn't count), unless something in the goal's own workspace needs the person first. Folded, it also shows a question waiting anywhere below it and the Spinner while any agent below it works.
- **A goal with no workspace below it is one row**, with its pull request's number where it has one. Most goals are one workspace with one pull request.
- **Archiving a workspace takes its row away**, pull request and all. The pull request stays on the forge and on the repository's pages (FDR-013). Archiving warns about an open pull request on the branch the worktree is on, and on any branch it has been on.
- **Repository groups, folding, filters, ordering, snoozing, locking and archiving** work on goals as FDR-016 describes them for workspace trees. Goals are dragged into an order; the rows under them follow theirs. Archiving a goal takes everything under it, and warns about every pull request still open there.

## Design Decisions

### 1. One workspace, one pull request

**Decision:** A workspace has one branch and at most its pull request. Geordi tells agents to keep to it and to start a workspace for each further pull request. It doesn't follow an agent across branches.
**Why:** Following the agent made a workspace a list of pull requests, and every view that showed one of them showed it beside a worktree that wasn't on it. The side pane, the terminals and the tasks must agree about which branch is there. With one branch per workspace they always do. Geordi already has what a stack needs: a goal, child workspaces, and starting a child from a named branch (FDR-002).
**Tradeoff:** Agents switch branches now and then, however they are told. When one does, the workspace shows the branch it is on now and that branch's pull request; the earlier one drops out of view (decision 5 keeps that from losing work). A stack costs an agent per layer.

### 2. The goal is the root workspace, not a new thing

**Decision:** A goal is a workspace with no supervisor. It has no separate record, title or lifecycle.
**Why:** Geordi already has all of it: the root's conversation plans and steers, its title names the goal, and archiving it takes the tree (FDR-016). A second kind of thing would have to be kept in step with the first, as projects (FDR-012) had to be, and were withdrawn.
**Tradeoff:** A goal can't outlive its root workspace, and two goals can't share one workspace.

### 3. A flat list of workspaces, shown as their pull requests

**Decision:** Every row sits directly under its goal, in the order the work merges, not under the agent that started it. A row is a workspace; there is no row without one.
**Why:** The order that matters to the person is the stack's: what merges first. Nesting by delegation put the frontend under the backend under the planner, although all three are steps of one feature. A row without a workspace (a pull request of an archived workspace, or of a branch left behind) had nothing good to open: the repository's page took the person out of the goal, and making a workspace for it on click grew into a feature of its own.
**Tradeoff:** Where an agent started a sub-agent for a reason of its own, that reason isn't shown in the sidebar. A goal no longer shows the pull requests of workspaces archived under it; those are on the repository's pages.

### 4. A rail for current dependencies

**Decision:** Draw a muted rail in the existing gutter for current dependencies within a goal and repository. At a fork, the first branch follows the inner line. The remaining siblings share one outer line. Lines pass unrelated rows without joining them. Folding a goal hides its rows and rails together.
**Why:** You can see which pull requests share a base without losing space for titles. A wide fork needs only two lines. Nested forks and a goal that depends on a row below it can use additional lines.
**Tradeoff:** Deeply nested forks leave less space between lines. The rail follows the base reported by the forge and does not preserve the history of merged branches.

### 5. A safety net at archive time

**Decision:** Geordi still asks Git which branches a worktree has been on, and the forge for their pull requests, only to warn about any still open when the workspace is archived, and to hold back offering Archive until then.
**Why:** The one harm of an agent switching branches is a workspace archived with a pull request still open on a branch it left. Checking for that covers it without a second model of the workspace.
**Tradeoff:** Until then, an open pull request on a branch left behind is out of view.

### 6. A row is its workspace, with its pull request's number

**Decision:** A row is titled by its workspace, and its pull request, where it has one, is a `#number` pill beside the row's standing. A goal's own pull request is on the goal's row, not a row of its own.
**Why:** The workspace's title says what the work is about in the person's words; the pull request's says what came of it. Showing the pull request in place of the workspace hid which workspace it was, and gave a goal two rows for one workspace. A row for each workspace, whatever it has, keeps the list one thing.
**Tradeoff:** The pull request's title isn't in the sidebar; a second line for it was tried and was too busy. The pill leaves less room for the workspace's title.

## Related

- **ADRs:** ADR-004 (the agent API), ADR-009 (live views), ADR-018 (upstream forges), ADR-019 (workspace supervision)
- **FDRs:** FDR-001 (workspaces), FDR-002 (agents starting agents), FDR-003 (workspace actions), FDR-013 (repository home page), FDR-016 (workspace navigation and delegation; this changes what its trees show), FDR-023 (diff review)

## Open Questions

- **Acting on a row's pull request** while its own workspace isn't open: merging the bottom of a stack from the goal, say.
- **A goal's last row merges.** Whether the goal then stands as done and offers archiving, or waits for the person to say so.
- **Enforcing the branch.** Whether Geordi should do more than tell the agent (refuse a checkout in the worktree, say), if agents keep switching.
