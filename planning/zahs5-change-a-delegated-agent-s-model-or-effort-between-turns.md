---
data:
  priority: low
  status: todo
  tags:
    - deferred
  type: feature
id: zahs5
title: Change a delegated agent's model or effort between turns
---
An orchestrator can't change a running child's model or effort. Consider optional `model`/`effort` on `send_message`, applied before the next turn without losing the worktree. First check that the host can reconfigure a live ACP session.