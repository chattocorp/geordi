---
data:
  priority: normal
  status: done
  tags:
    - outline
  type: bug
id: azzdx
title: Focus the current worktree with Cmd+.
---
Cmd+. (Ctrl+. on Windows and Linux) zooms the sidebar into the open worktree (FDR-019). A focused outline row or repository heading can still handle the shortcut. Zoom opens a hidden sidebar. Pressing the shortcut again restores the previous outline or goes up one level when the previous zoom is unknown.

Verified in Chromium from the reply box and terminal, with the sidebar hidden, through Back and Forward, and with a different outline row focused. Verified that the second press restores the previous outline with a different pane selected and after reloading the workspace. Added coverage for the shortcut command and for a sidebar row claiming the key.
