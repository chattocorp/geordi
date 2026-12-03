---
data:
  priority: normal
  status: done
  tags:
    - sidebar
  type: feature
id: jqqgv
title: Remove the sidebar outliner
---
Remove the item and folder editor from the sidebar. Keep repository groups and delegated workspaces. Replay older outline events to preserve existing workspace supervision and archive behavior.

## Outcome

- Removed folders, row moves and outline zoom. See ADR-019 for event replay.
- Compared workspace state with the base version across 1,247 workspaces in a read-only replay.
- Checked the sidebar in Chromium before and after a forge restart. Type checks, lint, tests and Sweet Release validation passed.