---
type: fix
---

Geordi now stops you from archiving a workspace when Git lists another worktree inside it. This protects files in the nested worktree even when the parent looks clean. Move or remove the nested worktree first.
