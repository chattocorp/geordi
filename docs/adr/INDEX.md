# Architecture Decision Records

| #                                                                | Decision                                                                 | Date       |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------- |
| [ADR-001](ADR-001-event-sourcing.md)                             | Event sourcing for all Geordi state                                      | 2026-11-14 |
| [ADR-002](ADR-002-forge-and-daemon-monorepo.md)                  | Forge and agent daemon in a TypeScript monorepo                          | 2026-11-14 |
| [ADR-003](ADR-003-live-daemon-channels-outside-the-event-log.md) | Live daemon channels outside the event log                               | 2026-11-14 |
| [ADR-004](ADR-004-agent-api-over-mcp.md)                         | An agent API over MCP, served by the forge                               | 2026-11-14 |
| [ADR-005](ADR-005-design-system.md)                              | A design system of tokens, utilities and components                      | 2026-11-14 |
| [ADR-006](ADR-006-upstream-forges.md)                            | Upstream forges through `forges`, from the daemon                        | 2026-11-14 |
| [ADR-007](ADR-007-detached-agent-turns.md)                       | Agent turns run detached from the daemon                                 | 2026-11-15 |
| [ADR-008](ADR-008-desktop-app.md)                                | A desktop app that runs forge and daemon unchanged                       | 2026-11-16 |
| [ADR-009](ADR-009-one-websocket-per-window.md)                   | What is live on a page comes over one WebSocket                          | 2026-11-16 |
| [ADR-010](ADR-010-agent-sessions.md)                             | Agents run as sessions, talked to for as long as they run                | 2026-11-17 |
| [ADR-011](ADR-011-shared-workspace-ui.md)                        | Share workspace components with the website                              | 2026-11-19 |
| [ADR-012](ADR-012-purging-archived-workspaces.md)                | Purging archived workspaces from the event log                           | 2026-11-20 |
| [ADR-013](ADR-013-hosted-forge-with-runner-daemons.md)           | A hosted forge with runner daemons                                       | 2026-11-23 |
| [ADR-014](ADR-014-watching-files-off-the-main-thread.md)         | The daemon watches files in a thread of its own, once per repository     | 2026-11-23 |
| [ADR-015](ADR-015-turn-review-blobs.md)                          | Keep turn review context in Git                                          | 2026-11-26 |
| [ADR-016](ADR-016-outline-items.md)                              | Items are the outline's primitive; workspaces are attached to them       | 2026-11-26 |
| [ADR-017](ADR-017-own-git-tooling-for-merging-up.md)             | Our own Git tooling for merging up the outline (deferred)                | 2026-11-26 |
| [ADR-018](ADR-018-the-forge-talks-to-upstream-forges.md)         | The forge talks to upstream forges; the daemon does what needs a machine | 2026-12-02 |
| [ADR-019](ADR-019-workspace-supervision-without-the-outline.md)  | Workspace supervision without the outline                                | 2026-12-03 |
| [ADR-020](ADR-020-team-members-and-sessions.md)                  | Team members and their worktree sessions                                 | 2026-12-16 |
| [ADR-021](ADR-021-workspace-checkpoints.md)                      | Workspace projection checkpoints                                         | 2026-12-29 |
| [ADR-022](ADR-022-tool-bodies-stay-in-the-log.md)                | What tools and turns hold stays in the log until someone opens it        | 2026-12-31 |
