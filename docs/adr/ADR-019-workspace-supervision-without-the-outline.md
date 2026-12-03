# ADR-019: Workspace supervision without the outline

**Date:** 2026-12-03

## Context

ADR-016 put workspace supervision in the sidebar's item tree. The sidebar no longer edits that tree. Existing event logs can include workspace moves, workspaces attached to former todos, and folders between a workspace and its supervisor.

## Decision

- Record the supervisor of a new delegated workspace in `workspace.created` as `parentId`.
- During replay, resolve historical folder placements and moves at the point where they occurred. The nearest workspace above a workspace in that former hierarchy is its supervisor. Preserve the effective relationship for agent access, questions, transcript replay and archiving.
- Keep item text and layout out of the navigation view. Old item streams stay in the log. Purging a workspace still removes its old item stream and old todo streams.

## Consequences

Existing installations can open their event logs as is. The sidebar groups workspaces by repository and keeps each supervision tree together under its root's repository. Folder placement and custom row order no longer affect the display.
