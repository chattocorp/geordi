# ADR-010: Agents run as sessions, talked to for as long as they run

**Date:** 2026-11-18

## Context

Starting a CLI for each turn made steering interrupt the running process. A background task could finish after its conversation had already closed. Geordi also needs to survive a forge or daemon restart during work (ADR-007).

## Decision

Each active workspace has a detached host that owns the pipes of its ACP wrapper. The desktop ships the same wrapper versions as the development daemon. The wrappers run the `claude` and `codex` the person has installed: Geordi ships neither (some 300 MB each). The host uses the pinned TypeScript SDK and ACP v2. For OpenCode the host starts the installed CLI directly with `opencode acp`. It uses the SDK’s v1 client and ends each turn when the prompt returns. The forge queues messages sent to a busy OpenCode workspace.

For the v2 wrappers, state updates distinguish message acceptance, foreground completion, and background activity.

The daemon writes commands to a private session directory. The host writes normalized events there. Each output record has a cursor scoped to the host instance. The forge records the cursor with the event and acknowledges it. The daemon advances its offset after the acknowledgment. After a reconnect the forge also knows which daemon owns each idle session.

The forge records every prompt with a delivery ID before sending it. On reconnect it resends outstanding prompts in order. The daemon ignores IDs already in the session input journal, and the host records a receipt when it reads each prompt. A receipt confirms delivery to the host. If a saved attachment becomes unreadable, the conversation records the delivery failure. Other workspaces continue to reconnect.

A message can reach the daemon before the acknowledgment of the turn end that released it, always so after a reconnect. The daemon therefore decides from what the host has written, acknowledged or not, whether a message steers a turn or starts one. One that starts a turn gets a new CLI if the settings it carries differ from those of the CLI that runs.

The forge records a question answer before it sends it. The host resolves each ACP request once and journals its receipt or withdrawal by question ID. On reconnect, the forge retries outstanding answers for running sessions. A receipt confirms acceptance at the host. The wrapper controls subsequent delivery to the model.

The host sends a working Codex session the steering extension it advertises. Claude accepts more input on its live prompt stream. Geordi keeps explicitly queued messages in its event log. Cancellation is a separate request. An idle host can retire after five minutes if the provider reports no outstanding work. A later message resumes the provider session.

The host or daemon marks a turn that was cut off from outside as `interrupted` when it reports the failure. This applies when a signal that Geordi did not send reached the host or ended the CLI, or when the host is gone without a word. An exit code is no evidence of a signal, whatever its value, and an error that the provider reports stays that error, unless a signal reached the host and the CLI refuses the prompt as it goes too. Two cases therefore remain ordinary failures with Retry: a SIGTERM to the Claude wrapper alone, which exits with code 0, and one to Codex's own app server alone, which its wrapper reports as a generic lost connection. A turn that was asked to stop counts as stopped, however it ends. The forge does the same for a turn the reconnecting daemon no longer knows.

An interruption ends the turn, whether Geordi was open or not. Geordi starts no agent because of one, as it opens or later: neither the agent itself, nor the one that leads or started it. The person resumes it with one button, which is Retry with other words. The agent goes on in the same session. What it did nothing about yet is repeated as its request, with its images, since its session may have nothing of it. An agent that had no session yet also gets the conversation before that. The turn belongs to what the agent was told before, so whoever gave it the work hears how it ends. Failures from before this was recorded stay failures.

What is said to a host too late to be read is handed to the next session, as after any other end of a session, and starts it. So does a prompt that no daemon had taken yet. A message that the CLI read just before it was cut off, while it was already doing something else, is in the conversation but may be missing from the session: Resume repeats it only if the agent did nothing afterwards. A real failure that a daemon reports only once Geordi is open again is told to the lead like any other.

If a host is gone without a word, the daemon works out from its receipts which messages it read. The others go to the next session.

## Consequences

Geordi owns conversation history, workspace identity and the agent API (ADR-004). A provider controls when it consumes live input and which background work it reports. A wrapper upgrade needs live checks for both. The first upgrade from one-process-per-turn ends old running turns.
