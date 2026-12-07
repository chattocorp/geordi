# FDR-024: Goals with pull requests

**Status:** Active
**Last reviewed:** 2026-12-07

## Overview

The sidebar lists **goals**, each with its pull requests, not workspaces with their delegation trees. A goal is what a person asked for: "Forum rooms", "Event Log → Audit Log". Agents are how it gets done. What a person looks at, reviews and merges are pull requests, so the sidebar shows those. The agents working on them are shown at work on them, and the workspaces and sub-workspaces they work in become a detail one level down. This exists because one feature split across a planner, three builders and their reviewers made seven sidebar rows, when the person only cared about three pull requests and one question.

## Behavior

- **A goal is a root workspace.** Every workspace a person starts is a goal. Its conversation is where the goal is planned and steered, and the goal is named after it (FDR-001).
- **Under a goal, a row is a piece of work, never an agent**: a **pull request**, or a **draft** (a branch with work and no pull request yet). Each is worked on by one workspace at most: the one whose worktree has its branch checked out now, which may be the goal's own or one below it. A branch is checked out in one worktree at most.
  - **The branch a workspace is on** is its row: its pull request where it has one, else its draft, under the workspace's title. When the pull request opens, the draft becomes it in place.
  - **Pull requests no workspace works on any more** stay under the goal: those of branches its workspaces have left (FDR-022), and those of workspaces below it that were archived. Archiving the workspace doesn't make the pull request go away. Such a row opens the pull request's page in its repository (FDR-013).
  - A draft whose workspace is archived is gone: nothing is left of it to review.
- **Every row sits directly under its goal**, however deep the agent that made it was started. Who started whom isn't shown in the sidebar. It stays visible inside the goal.
- **Agents show as activity on their row**: the Spinner while the workspace working on it works, also while an agent sharing its worktree (a reviewer) does. Agents sharing a worktree have no row of their own. They stay conversation tabs in its workspace (FDR-002).
- **A pull request's row** shows its number as a pill before its title, and the pull request icon, whatever its state. How it stands (merged, checks failing, ready) is said at the row's end, once. A draft has the branch icon.
- **Order under a goal:** a stack reads from the bottom up, in the order it merges, joined by a rail: a dot for each of its pull requests and a line to the one it builds on, as in the pull request pane (FDR-022). Where two pull requests build on the same one, the stack forks: each branch is listed in full before the next, the first stays in its parent's lane and the others take a lane beside it, as a Git history graph draws them. A stack stays one when its bottom merges, although the forge then moves the next pull request's base to the branch the bottom merged into. Pull requests that build on nothing else in the goal stand alone: those merged come first, as they landed; the others after the stacks, newest first; then the drafts. A pull request started from `main` after another merged doesn't build on it, and isn't drawn on a rail with it.
- **The goal row sums up what is under it**: how many of its pull requests have merged ("1 of 3 merged"; a closed one doesn't count), unless something in the goal's own workspace needs the person first. Folded, it also shows a question waiting anywhere below it and the Spinner while any agent below it works.
- **A goal whose only work is its own branch's pull request, or none, is one line**, as every workspace was before. Most goals are one workspace with one pull request, and they look as they did.
- **Picking the goal row** opens the root workspace. **Picking a row a workspace works on** opens that workspace. What can be done next (merging, say) is offered on the row of the pull request it is about.
- **Repository groups, folding, filters, ordering, snoozing, locking and archiving** work on goals as FDR-016 describes them for workspace trees. Goals are dragged into an order; the rows under them follow theirs. Archiving a goal takes everything under it, and warns about every pull request still open there.

## Design Decisions

### 1. Pull requests, not agents, under a goal

**Decision:** The rows under a goal are pieces of work: pull requests, and work that hasn't become one yet. Agents are shown at work on them, not as rows.
**Why:** The person's part in delegated work is deciding, reviewing and merging. A row per agent showed how the work was organised. A row per pull request shows what is left to do, and there are fewer of them. A reviewer, a helper or a CI fix adds no row.
**Tradeoff:** The delegation tree is no longer visible at a glance. Who started whom is one level down, in the goal.

### 2. The goal is the root workspace, not a new thing

**Decision:** A goal is a workspace with no supervisor. It has no separate record, title or lifecycle.
**Why:** Geordi already has all of it: the root's conversation plans and steers, its title names the goal, and archiving it takes the tree (FDR-016). The pull requests come from FDR-022. A second kind of thing would have to be kept in step with the first, as projects (FDR-012) had to be, and were withdrawn.
**Tradeoff:** A goal can't outlive its root workspace, and two goals can't share one workspace.

### 3. A flat list under the goal

**Decision:** Every row sits directly under its goal, in the order the work merges, not under the agent that started it.
**Why:** The order that matters to the person is the stack's: what merges first. Nesting by delegation put the frontend under the backend under the planner, although all three are steps of one feature.
**Tradeoff:** Where an agent started a sub-agent for a reason of its own, that reason isn't shown in the sidebar.

### 4. A row is a branch's work; a workspace is attached to it, or not

**Decision:** A row is a pull request or a draft, keyed by its branch. The workspace working on it is the one with that branch checked out now, if any. A pull request outlives its workspace: it stays with the goal, unattached, until the goal is archived.
**Why:** Workspaces come and go (an agent finishes, is archived, another continues on its branch); the pull request is what the person reviews and merges, and it is still there. Git allows a branch in one worktree at a time, so there is never more than one workspace to show.
**Tradeoff:** Geordi asks the forge about the last branch of each archived workspace below a goal, in the background. It knows only the branch a workspace was last on, so a pull request of a branch an archived workspace had left earlier isn't found.

### 5. One row is one line

**Decision:** A goal with at most one row is shown as a single line, not a goal with one row under it.
**Why:** Most work is one workspace with one pull request. Nothing new should show where nothing new is to be said (FDR-022).
**Tradeoff:** A goal changes shape when its second row appears.

### 6. Git says what a pull request builds on, once the one below has merged

**Decision:** A pull request whose base is no other pull request of the goal builds on the nearest merged one whose last commit its branch holds, and its base branch doesn't. The daemon asks Git, fetching a deleted branch's commit from `origin` where it lacks it; the forge keeps the answers in memory.
**Why:** When the bottom of a stack merges, the forge moves the next pull request's base to `main` and the link is gone upstream. The merged pull request would drop out of the stack just when the order matters most: what merged, and what comes next.
**Tradeoff:** A branch rebased onto `main` after the merge no longer holds the merged commit, and leaves the stack. Where the bottom was merged with a merge commit, its commit is in `main` too, and the link can't be told from a branch merely started later; it isn't drawn.

## Related

- **ADRs:** ADR-004 (the agent API), ADR-009 (live views), ADR-019 (workspace supervision)
- **FDRs:** FDR-001 (workspaces), FDR-002 (agents starting agents), FDR-016 (workspace navigation and delegation; this changes what its trees show), FDR-022 (a workspace's pull requests)

## Open Questions

- **A pull request page.** Picking a row a workspace works on opens that workspace. A page for the pull request itself, with the diff, checks and actions, and the agent's conversation as a tab, may suit it better.
- **Acting on a row's pull request** while its own workspace isn't open: merging the bottom of a stack from the goal, say. The actions follow the branch a worktree is on (FDR-022).
- **A goal's last row merges.** Whether the goal then stands as done and offers archiving, or waits for the person to say so.
