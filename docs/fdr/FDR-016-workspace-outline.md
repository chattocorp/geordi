# FDR-016: Workspace navigation and delegation

**Status:** Active
**Last reviewed:** 2026-12-03

## Overview

The sidebar lists workspaces by repository. Delegated workspaces appear under their supervisors so a person can follow related work together.

## Behavior

- Repository groups appear by name. Within a group, new workspaces come first among their siblings.
- Each delegation tree appears in its root workspace's repository group, including child workspaces that use other repositories. Agents sharing a worktree appear as conversation tabs in its workspace (FDR-002).
- You can fold a repository group or a workspace's descendants. The browser remembers which groups and workspaces you folded.
- You can filter by repository or show only active workspaces. The repository filter keeps the ancestors and descendants of matching workspaces in view.
- Marking a workspace inactive puts its descendants aside with it. Archiving takes the whole subtree, across repositories, and includes agents sharing their worktrees. A locked workspace prevents the entire archive operation (FDR-015).
- Existing workspaces keep their supervisors, including relationships formed by a move in the former outliner. Workspaces previously filed in folders appear in their repository groups.

## Design Decisions

### 1. Show supervision in the sidebar

**Decision:** Group workspace trees by repository and show each workspace under its supervisor (ADR-019).
**Why:** A person can find work by repository and follow delegations in one list.
**Tradeoff:** A child in another repository appears under its supervisor's repository group.

## Related

- **ADRs:** ADR-004, ADR-019
- **FDRs:** FDR-001, FDR-002, FDR-015
