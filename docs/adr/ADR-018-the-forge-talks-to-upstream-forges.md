# ADR-018: The forge talks to upstream forges

**Date:** 2026-12-02

Supersedes the part of ADR-006 that has the daemon do the talking. The `forges` library, `origin` as the upstream and the credential sources stay.

## Context

ADR-006 had the daemon talk to upstream forges (GitHub and the like), because it is on the machine with the repository and has the person's credentials. In the all-in-one app that was true and convenient.

ADR-013 changes the picture: one forge on a server, several daemons as runners. Upstream data then has no natural daemon to come from:

- Several daemons could serve the same repository. Either each asks the forge the same thing, or one has to be elected, with leases and failover, for work that has nothing to do with a machine.
- Each daemon would ask with its owner's credentials. People see different things upstream (private repositories, forks), so what is shown would depend on which daemon happened to ask.
- Webhooks, which make upstream data current without polling, arrive at the forge, which is what can be reached.
- A hosted forge should know what happens upstream while every daemon is offline.

We considered merging forge and daemon into one process, which would remove the question. We keep them apart: runners on other machines (ADR-013), agents that outlive a forge restart (ADR-003) and keeping agent workloads out of the process that holds the event log all depend on it.

## Decision

The line between the two processes is drawn by what a job needs:

- **The daemon does what needs a machine:** worktrees, Git, agent processes, terminals, watching files, scripts.
- **The forge does what belongs to repositories and people:** history, the UI, and everything upstream: reading issues and pull requests, how a branch's pull request stands, acting there (merging, auto-merge, ready for review), and later syncing upstream data and receiving webhooks.

Where an upstream job needs a local fact (the `origin` URL, where a branch is pushed, the commit a worktree has checked out, a release review), the forge asks the daemon for that fact and does the rest itself. Where local work needs an upstream fact (the base of a workspace's pull request, whether it was merged), the forge tells the daemon.

Credentials come from the forge's environment, in the same convention as before (`FORGES_*`, else the GitHub CLI's login, else anonymous). The desktop app and `geordi` start both services with the same environment (ADR-008), so nothing changes for the person. A hosted forge will need credentials of the repository's own (a token, later an app installation) and, for acting on someone's behalf, per-person tokens.

The move is made in steps, each leaving Geordi working:

1. Repository-level reads (a repository's issues and pull requests, whether the forge can read a repository): they need only the `origin` URL.
2. How each workspace's branch stands upstream (standings), with the pull request's base and state sent down to the daemon for comparisons, archiving and continuing after a merge.
3. Acting upstream: merging, auto-merge, ready for review.

All three are done. For step 2, the daemon answers one question about a worktree (`upstreamBranch`: its remote, its branch there, the commit it was last pushed or fetched at), and is told of the pull request (`worktree.pull`).

With one place asking, it can ask for everything at once. On GitHub, signed in, one GraphQL request every ten seconds lists the most recently updated pull requests of every repository in use, with their heads and the state of their checks. Only worktrees whose pull request changed there are looked at again; the rest is looked at every few minutes. An open pull request is still read every minute, since a conflict with a moved base is not an update of it, and every ten seconds while its checks run. Other forges, and GitHub without credentials, are listed one repository at a time, as before.

For step 3, the forge reads what would be merged and has the daemon review it (`reviewMerge`): it refuses unless the worktree is at that very commit, and says what release a person has to confirm. The forge then merges exactly that commit, and tells the daemon to fetch it (`fetchUpstream`). Before a worktree continues with new work after a merge, the forge checks the pull request and names the branch it was for; the daemon moves the worktree only if it is still on that branch.

Only the forge uses `@geordi/upstream`. The daemon reaches a forge through Git alone.

## Consequences

- One place asks upstream forges, with one cache and one view of rate limits, whatever the number of daemons.
- Upstream data can be synced and kept by the forge (a cache, rebuilt from upstream at will), and webhooks have somewhere to go.
- The forge holds forge credentials, which ADR-006 avoided. For a hosted forge that is unavoidable: a forge that mirrors GitHub needs GitHub credentials.
- Polling costs the same whatever the number of worktrees, and grows slowly with the number of repositories. It is what webhooks would replace.
- Some upstream jobs need a round trip to a daemon for a local fact first.
