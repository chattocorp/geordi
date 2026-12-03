---
data:
  priority: low
  status: done
  tags:
    - deferred
  type: feature
id: zahs5
title: Change a delegated agent's model or effort between turns
---
Done. The person's picker already worked: verified live in the dev app (Haiku turn, then Sonnet picked, next turn answered claude-sonnet-5-5); the daemon restarts the CLI with the new settings between turns (turn-starts.ts). Agents now get the same through `send_message` (`model`, `effort`), for agents they supervise only; checked against list_models, an effort the new model lacks is dropped, and the message queues for the next turn (interrupt: true while running is refused).