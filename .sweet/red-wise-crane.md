---
type: fix
---

Archived workspaces no longer leave part of their files behind. The desktop app could not delete a worktree that had Electron installed, and tried again each time it started. What was left over is deleted the next time you open Geordi.
