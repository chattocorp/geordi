# FDR-031: Linked issues

**Status:** Active
**Last reviewed:** 2026-12-28

## Overview

A workspace can be linked to the upstream issues its work is meant to address. The person sees what a team is working on, and finds the workspaces that work on an issue from the issue's own page.

## Behavior

- A workspace can have several issues, and an issue several workspaces. A link belongs to the whole team, whichever of its sessions made it.
- A workspace started from an issue with **Start workspace** is linked to it from the start, also when you rewrite the prompt. If you pick a repository without that issue before starting, the workspace starts without the link.
- You and the agents can link and unlink issues at any time. Agents are told to link an issue when the work is meant to address it, not each one that is mentioned.
- Mentioning an issue in a message (`#123`, or its address) never links it.
- Only issues of repositories the team works in can be linked: its own, and those it started agents in. Pull requests, issues elsewhere and anything that is not an issue's address are refused, with the reason.
- Linked issues show their title and whether they are open or closed. Until the forge has answered, an issue shows as its number and link. If the forge cannot be asked, what was last known stays.
- An issue's page and the repository's lists lead to the workspaces linked to it, also to those of another repository. Archived workspaces do not count.
- Links stay when an issue is closed.

## Design Decisions

### 1. Say it, don't guess it

**Decision:** A link is made by a person, an agent, or by starting from an issue. Geordi does not derive links from messages, branch names or the issues a pull request closes.
**Why:** Conversations mention many issues as background. A wrong link misleads more than a missing one, and a pull request exists only late in the work.
**Tradeoff:** An agent can forget to link.

### 2. Only the link is recorded

**Decision:** The link is an event with the issue's address, number and repository in Geordi (ADR-001). Its title and state are live data, asked of the forge and kept in memory (ADR-003, ADR-018).
**Why:** The forge owns the issue. With the number and repository recorded, the link shows after a restart before any forge or daemon has answered.
**Tradeoff:** Titles are missing for a moment after a restart.

### 3. Look seldom, and together

**Decision:** All linked issues that are due are read together about every ten minutes (hourly without credentials), and sooner when a pull request of their repository changed.
**Why:** No listing says when an issue changes, and the request budget is shared with pull requests. Most issues are closed by merging one.
**Tradeoff:** An issue closed by hand can show as open for some minutes.

### 4. The issue itself is never touched

**Decision:** Linking does not comment on, assign or close the issue.
**Why:** What others see upstream is the person's decision.
**Tradeoff:** Nobody upstream can tell that a workspace works on the issue.

### 5. No links for pull requests

**Decision:** Pull requests cannot be linked by hand.
**Why:** Geordi already finds a team's pull requests by their branches and by what agents report (FDR-029).
**Tradeoff:** Work on someone else's pull request has no link of its own.

## Gates

- Agents of the team can link and unlink. An agent the team started in another repository cannot, as with todos.
- External clients can read the links of workspaces they may see, for issues in repositories they were granted. They cannot change them.

## Related

- **ADRs:** ADR-001, ADR-003, ADR-006, ADR-009, ADR-018
- **FDRs:** FDR-001, FDR-002, FDR-013, FDR-029
