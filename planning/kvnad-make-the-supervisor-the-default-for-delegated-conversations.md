---
data:
  priority: normal
  status: done
  type: feature
id: kvnad
title: Make the supervisor the default for delegated conversations
---
Delegated workspaces show a branch icon in the outline and conversation tabs. The conversation names its current supervisor and offers Message supervisor. The conversation menu opens a direct reply and closing it keeps the draft. The usual reply box returns when a workspace reports to the person. See FDR-002 and FDR-019.

Verified in Chromium with standalone and shared-worktree conversations, including supervisor focus, direct replies, draft retention and a narrow dark view. Live-view tests cover moving delegated and person-started workspaces. Type checks, lint, tests and Sweet Release validation passed.