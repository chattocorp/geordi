---
data:
  priority: normal
  status: done
  tags:
    - deferred
  type: feature
id: yghcj
title: Keep child reports from taking over the conversation with the person
---
Evidence (session 258976ec, 2026-12-03): one report steered 3 s after the person asked something and was swallowed; others woke the idle lead into new turns about other work, so its last message was rarely about the person's topic.

Decision: keep the mechanics (steer while running, wake while idle), as agent CLIs do with background results. Holding reports for the person's next message would be a Geordi-only mode. Instead, a delegating workspace is told: the person's conversation comes first; answer them, mention a report in a line or two; in a turn a report started, act on it, say only what matters, end the turn (`REPORTS` in instructions.ts).

Measure in the next real orchestration.