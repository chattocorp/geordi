# ADR-020: Team members and their worktree sessions

**Date:** 2026-12-16

## Context

A team can work on two pull requests at once. The same developer and reviewer need access to both branches. A running provider session already has a working directory, a conversation and a resume ID. Moving it during a turn can send an edit or a review to the wrong checkout.

## Decision

- Use the first session's workspace ID as the stable team member ID. Existing members already have one. For each additional session, record that member ID on the new workspace. Never infer identity from a name or preset.
- Route an assignment by member and worktree within the active team. Reuse the active session for that pair or create one with the member's role and settings. Without a target, use the member's original session. Only the lead can request a new worktree through a team message. Any session can address any other, including one of the same member, but not itself.
- Keep each provider session in its own workspace under the existing daemon lifecycle (ADR-010). Sessions on the same worktree share its files and terminals. Each retains its own transcript, delivery queue and resume ID.
- Keep authors and mentions stable across sessions. Record the actual sending and receiving sessions when they differ from those IDs. Use those sessions to filter addressed messages on replay. Count outgoing pings across the member's sessions.

## Consequences

Existing event logs need no conversion. Regular workspaces and the daemon protocol stay unchanged. A new session starts with the assigned task and can read public discussion. The sender must include any relevant context from another checkout. Parallel sessions use separate provider capacity and count toward the existing concurrency limit.
