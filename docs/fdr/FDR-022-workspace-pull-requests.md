# FDR-022: A workspace's pull requests

**Status:** Active
**Last reviewed:** 2026-12-07

## Overview

An agent may open several pull requests from one workspace, often a stack where each builds on the one before, by switching branches as it goes. Geordi follows it: a workspace shows the pull requests of every branch its worktree has been on, not only the last. This exists because a workspace that showed only its last pull request looked done and was archived, with three pull requests still open.

## Behavior

- **Which branches.** Every branch the workspace's worktree has been on, as Git remembers it, plus the one it is on now. Renaming a branch doesn't make a second one. The repository's main branch and the workspace's base are left out: checking them out is not work of its own.
- **Which pull requests.** Geordi asks the upstream forge for the pull requests of those branches, as it asks for one today. Branches without one are not shown.
- **The workspaces below it.** The pull requests of the workspaces it started, and those they started in turn, are listed with its own: those in the same repository, in a worktree of their own, not archived. Geordi knows them already, from each workspace's own standing. Where one builds on another, the rail joins them, so a stack split across workspaces reads as one. Picking one shows it, and **Open workspace** goes to the workspace that has it.
- **The pull request tab.** The tab names the selected pull request, and the pane shows its details. When there are several pull requests, the pane lists them above the selected one's details, newest first, with their numbers, titles and status. A rail joins stacked pull requests, with a dot in the merged colour once each one merges.
- **Review changes.** Picking a pull request also selects its changes. **Review changes** opens the Changes tab for that pull request, and the picker in Changes can switch to another pull request or back to **Workspace changes**, the starting view. A pull request's files and combined diff come from its upstream forge, including after merge. Each file shows the diff context the upstream forge provides.
- **The actions** follow the pull request of the branch the worktree is on now, as today. The others are seen and opened from the tab. The ribbon says where the work stands as the sidebar does.
- **In the sidebar.** Only a workspace's own pull requests count: those below it stand in their own workspaces. A workspace with one pull request stands as today. With several, its standing is how many have merged, as a ring in the merged colour ("2 of 4 merged"). It stands as **Merged** only when all have merged. A closed pull request was given up: it is left out of the count. What goes wrong on the branch the worktree is on now (failing checks, conflicts, changes requested) or is to be done there (uncommitted or unpublished work) is still said first.
- **Archiving** warns about every pull request still open, on any of the workspace's branches, by number and title. Those of the workspaces below it are warned about as theirs, since archiving takes them along.
- **A stack stays in one workspace.** Every turn tells the agent to keep to one branch where it can, and to make several pull requests, such as a stack, in this workspace, switching to a branch for each, not to hand them to another workspace. It isn't reminded after a switch. Geordi follows whatever it does.

## Design decisions

### 1. Follow the agent, don't constrain it

**Decision:** Geordi shows every pull request a workspace's branches have, instead of keeping each workspace to one branch.
**Why:** Agents switch branches when they build a stack, however they are told. Telling them not to, and reminding them afterwards, didn't stop it, and every miss left pull requests out of view. What Geordi shows has to be right whatever the agent does.
**Tradeoff:** A workspace's pull request pane, standing and archive check deal in a list, not one pull request.

### 2. A stack in one workspace, not across several

**Decision:** Agents are told to build a stack in the workspace it starts in, and no longer to stack a further pull request in a workspace of its own.
**Why:** That suggestion dated from when a workspace showed one pull request, and a second workspace was the only way to see a second. With every branch's pull request shown here, it split stacks across workspaces, and the stack view never showed them together. A stack is sequential, so separate workspaces bought little.
**Tradeoff:** Agents still hand a pull request to a child where another agent working in parallel helps: decision 3 shows those too.

### 3. List the pull requests of the workspaces below

**Decision:** A workspace lists the pull requests of the workspaces below it in its repository with its own. They are shown, not counted: the sidebar's merged count stays with its own.
**Why:** Agents split work across workspaces where that buys something (one building the frontend while another fixes the backend's checks), and the person reads the work where it started. Geordi already knows who started whom and how each worktree stands, so nothing more is asked of the forge, and the list is as fresh as each child's own. Counting them here as well would say the same work twice.
**Tradeoff:** A pull request someone stacks on a workspace's branch from outside Geordi, or from a workspace it did not start, is not listed. Picking one below offers no actions here; they are in its own workspace.

### 4. Branches from Git's own memory

**Decision:** The daemon reads the branches from the worktree's record of where its HEAD has been (Git's reflog), through Geordi's own way of running git, which never trusts the worktree's metadata. Nothing is stored in the event log.
**Why:** Git already remembers every checkout, including ones Geordi never saw (a switch while the forge was down). A second record could disagree with it. Pull requests are upstream state: asked on demand, cached briefly, never stored (ADR-018).
**Tradeoff:** Git expires old entries (after 90 days by default), and a worktree made anew (Restore) starts with a fresh memory.

### 5. The merged count replaces "Merged into" and "Land on main"

**Decision:** The standing "Merged into `<branch>`" and the action **Land on `<main>`** go. A pull request merged into another of the workspace's branches simply counts as merged; the workspace stands as merged once every one of its pull requests has.
**Why:** "Merged into" was the only sign that work hadn't landed, because the other pull requests were out of view. With all of them in the count, the one still open is what keeps the workspace from looking done. Landing what is left is merging the open pull requests, which the person can see and do now.
**Tradeoff:** Geordi doesn't land a stack in order by itself. A pull request merged into a branch whose own pull request is then closed unmerged counts as done, though its work never reached the main branch.

### 6. Show the list only when there is a choice

**Decision:** The list, rail and count appear only when there are two or more. Any pull request can be opened in Changes.
**Why:** Most workspaces have one pull request. A calm screen comes first; nothing new shows where nothing new is to be said.

## Known limitations

- **Squash merges.** Once a lower pull request is squashed into the main branch, the branch above it still carries the original commits. Workspace changes show them until the agent rebases, as Sync does for any branch behind its base (FDR-003).
- **Branch names.** Pull requests are found by branch name. A name reused for new work after its pull request merged would show the old pull request too, until the branch leaves the reflog.
- **Old pull requests.** The other branches' pull requests are found among the repository's 100 most recently updated ones, and remembered once found, while the forge runs. A pull request older than that, never seen since the forge started, is missing from the list.

## Related

- **ADRs:** ADR-003 (live channels), ADR-018 (upstream forges)
- **FDRs:** FDR-001 (workspaces), FDR-003 (workspace actions), FDR-016 (workspace navigation and delegation)

## Open questions

- **Acting on a pull request that isn't current.** Should the pane offer Merge or Ready for review for any listed pull request, or only for the branch the worktree is on?
- **Continue** moves a workspace to a new branch after its pull request merges. Should the old branches' pull requests stay in the list, or does Continue start the list afresh?
- **Forgotten branches.** Should Geordi keep the branches it saw (the `workspace.switched` moves it already records) to cover what the reflog loses on expiry or Restore?
