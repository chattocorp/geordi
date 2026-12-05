# ADR-019: Workspace supervision without the outline

**Date:** 2026-12-03

## Context

ADR-016 put workspace supervision in the sidebar's item tree. The sidebar no longer edits that tree. Existing event logs can include workspace moves, workspaces attached to former todos, and folders between a workspace and its supervisor.

## Decision

- Record the supervisor of a new delegated workspace in `workspace.created` as `parentId`.
- During replay, resolve historical folder placements and moves at the point where they occurred. The nearest workspace above a workspace in that former hierarchy is its supervisor. Preserve the effective relationship for agent access, questions, transcript replay and archiving.
- Send the resulting workspace positions as the sidebar's default order. Old item streams stay in the log. Purging a workspace still removes its old item stream and old todo streams.

## Consequences

Existing installations can open their event logs as is. The sidebar groups workspaces by repository and keeps each supervision tree together under its root's repository. It preserves the relative order of workspaces within their new groups, including the positions of workspaces from former folders.
