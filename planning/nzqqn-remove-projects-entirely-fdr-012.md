---
data:
  priority: normal
  status: done
  tags: []
  type: task
id: nzqqn
title: Remove projects entirely (FDR-012)
---
Projects (FDR-012, feature qae71) are deprecated: as of 2026-11-21 new ones can no longer be started (repository chooser, sidebar, `createWorkspace` requires a `repoId`). Existing projects still work, archive and restore. In a later version, remove them from the app entirely.

## Scope

- **Existing projects:** decide how old project workspaces are handled on replay (`legacy.ts`): dropped, or kept readable in the archive.
- **Forge:** `repoId` becomes `string`, never `null`; `locate()` folds into `ref()`; drop `isProject`, the project rule in `sees`, the `project` caller kind and description in `mcp.ts`, the project text in `instructions.ts`, the project branches in `workspaces.remote.ts` (restore), `archive.ts`, `family.ts`, `views.ts`, the picture route, and the Projects section of the sidebar.
- **Protocol / daemon:** drop `ProjectRef`, `closeProject`, `projectPicture`; remove `apps/daemon/src/projects.ts` and its uses (`main.ts`, `turn-starts.ts`).
- **Tests and stories:** remove project cases (`workspaces.spec`, `mcp.spec`, `archive.spec`, `archive-preview.spec`, `turn-starts.spec`, Sidebar/Archive stories).
- **Docs:** FDR-012 to Withdrawn; remove projects from `CLAUDE.md` and FDR-002; breaking release note.
- Leave project folders on disk alone.

## Acceptance criteria

- No code path handles a workspace without a repository.
- `pnpm check && pnpm lint && pnpm test && sweet doctor` pass.

## Outcome (2026-11-30)

Done on `geordi/remove-projects`.

- **Replay:** `legacy.ts` drops every `workspace.created` without a `repoId` (projects, active or archived) and the agents that shared their folder; children they started in a repository lose their parent, and `workspace.moved` under a dropped project lands at the top. Events stay in the log, unread. Project folders on disk are left alone.
- **Forge:** `repoId` is `string`; `locate()` is gone (`ref()` everywhere); `isProject`, the project rule in `sees`, the `project` MCP caller kind and texts, the project instructions, and the project branches in restore, archive, views, standings, the picture route, sidebar (no "Projects" group in `sidebarRows`), outline (`project` flags in `outlineRows`/`dropTarget`), command palette, WorkspaceView and Archive are removed.
- **Protocol / daemon:** `ProjectRef`, `closeProject`, `projectPicture`, `projects.ts` and `GEORDI_PROJECTS_DIR` removed.
- **Docs:** FDR-012 Withdrawn; AGENTS.md, FDR-002, FDR-014/016/019, ADR-004/012 and self-hosting updated; breaking release note.
- `pnpm check && pnpm lint && pnpm test && sweet doctor` pass.
