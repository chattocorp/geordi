---
data:
  priority: normal
  status: done
  type: feature
id: vt0ek
title: Workspace scratchpad (FDR-021)
---
A per-workspace scratchpad: a Markdown editor as a tab in the side area, for the person's notes and todos.

## Outcome

- The scratchpad is the worktree's `.context/scratchpad.md`, not events: the daemon reads and writes it (`scratchpad.ts`), and the forge sends it with the workspace's view when the file changes.
- `MarkdownEditor` in `#lib/ui` (CodeMirror 6, styled Markdown source, clickable task checkboxes), with stories.
- `Scratchpad` pane saves after a pause in typing, on leaving the editor and the page.
- Agents are told of the file (`instructions.ts`) and write it as any file; the editor shows their changes.
- First tab beside the conversation. Recorded in FDR-021.
