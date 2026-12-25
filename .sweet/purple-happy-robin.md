---
type: fix
---

Geordi now checks that a worktree’s Git links are unchanged before it starts your agent again for a message it had not read. If they were changed, the agent does not start and you see why.
