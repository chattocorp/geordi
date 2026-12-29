# ADR-021: Workspace projection checkpoints

**Date:** 2026-12-29

## Context

Replaying years of agent output to open the sidebar makes startup depend on how much history people keep. A workspace can have thousands of events whose transcript we discard on archive. Even those events can affect sender attribution, supervision, thread summaries and later restores. Skipping them would change the projection.

## Decision

Keep the event log authoritative (ADR-001). Store one disposable checkpoint of the workspace projection in the same SQLite database. It includes the last applied sequence and all the reducer's indexes, including the state used to translate legacy events. Include transcripts for running turns so a tool result or streamed message can pick up where it left off. Idle transcripts, runtime listeners and services stay out. V8 serialization preserves shared references, maps and sets. Zstandard compression with a frame checksum limits disk usage and detects damaged payloads.

Restore a compatible checkpoint and replay subsequent events in order. If the checkpoint is missing, incompatible or unreadable, replay from the beginning. **Bump the workspace checkpoint version whenever a change to the reducer, its indexes or event translation can change the result of replaying existing events.**

After the sequence advances by 10,000, schedule a save five seconds later. Capture the sequence and state together, compress asynchronously, then replace the row in a single statement. Events during compression remain in the log for the next replay. A reducer failure stops checkpointing for that projection.

Deletion invalidates checkpoints in the same transaction, including when an older forge purges events (ADR-012). Cancel pending saves and wait for a clean replay before caching again. The pre-purge backup keeps the checkpoint that belongs to its own log.

## Reading a conversation

The workspace projection exposes the transcript as a non-enumerable property. Summaries and checkpoints skip it. The first read reconstructs an unloaded conversation with the same reducer, using its workspace and legacy session streams. A read during a batch stops at the last applied sequence, even though SQLite already contains later events. Keep facts from other streams, such as the author of a base change, in the projection.

After startup, keep a conversation while a turn is running or a live view follows it. Keep it for another 30 seconds after the last use to cover switching between tabs. Archiving and purging release it immediately. On a full replay, discard idle transcripts once the indexes are ready.

## Consequences

The first startup after a purge or an incompatible change still pays for full replay. Subsequent startups read the current projection and the tail of the log. Saving takes temporary memory and synchronous time to serialize and write. The snapshot can still grow with running turns. Opening an idle conversation costs one stream replay when it is no longer in memory. No checkpoint is required for recovery.
