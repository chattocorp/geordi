# FDR-016: Workspace navigation and delegation

**Status:** Active
**Last reviewed:** 2026-12-29

## Overview

The sidebar lists workspaces by repository. Delegated workspaces appear under their supervisors so a person can follow related work together.

## Behavior

- Repository groups start in alphabetical order. Drag a repository heading to move the whole group. New repositories follow the groups you arranged.
- New workspaces come first among their siblings.
- You can drag a workspace before or after a sibling, or use **Move workspace** in its context menu. Its descendants move with it. The browser remembers the order.
- Each delegation tree appears in its root workspace's repository group, including child workspaces that use other repositories. Agents sharing a worktree appear as conversation tabs in its workspace (FDR-002).
- You can fold a repository group or a workspace's descendants. The browser remembers which groups and workspaces you folded.
- With a row focused, **Up** and **Down** move between visible rows across repository groups. **Right** expands a group or moves to its first child. **Left** collapses it or moves to its parent. **Enter** opens the focused link. **Tab** reaches the other controls on a row.
- You can filter by repository or include snoozed workspaces. The repository filter keeps the ancestors and descendants of matching workspaces in view.
- Snoozing a workspace hides its descendants with it (FDR-001). Archiving takes the whole subtree, across repositories, and includes agents sharing their worktrees. If the subtree spans repositories, the confirmation lists the affected workspaces under their own repositories (FDR-001). A locked workspace prevents the entire archive operation (FDR-015).
- Existing workspaces keep their supervisors, including relationships formed by a move in the former outliner. On upgrade, the sidebar uses the previous workspace order within each group. Workspaces previously filed in folders appear in their repository groups.

## Design Decisions

### 1. Show supervision in the sidebar

**Decision:** Group workspace trees by repository and show each workspace under its supervisor (ADR-019).
**Why:** A person can find work by repository and follow delegations in one list.
**Tradeoff:** A child in another repository appears under its supervisor's repository group.

### 2. Remember the order in the browser

**Decision:** Treat repository and workspace order as a browser preference, like folds and filters.
**Why:** You can arrange the sidebar to suit your work while preserving repository groups and supervision.
**Tradeoff:** Each browser keeps its own changes to the order it starts with.

## Related

- **ADRs:** ADR-004, ADR-019
- **FDRs:** FDR-001, FDR-002, FDR-015, FDR-024 (planned: goals with their pull requests in place of the trees)
