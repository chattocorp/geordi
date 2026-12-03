---
data:
  priority: normal
  status: done
  tags:
    - forge
    - ui
  type: feature
id: wcvbf
title: Refresh open issue and pull request lists
---
The repository’s Issues and Pull requests tabs refresh once per minute while open. The refresh button fetches immediately. A failure keeps the last result visible. Refresh preserves the active filter, search, and loaded page count. See FDR-013.

Verified the GitHub lists in Chromium, including closed-issue search, manual refresh, two loaded pages of pull requests, automatic refresh, and restoration after the forge and runner reconnect. Tests cover shared reads, new pagination cursors, and preserving the visible pages through an upstream failure.