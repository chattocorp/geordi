# FDR-003: Workspace actions

**Status:** Active
**Last reviewed:** 2026-12-29

## Overview

Each worktree and pull request in Outline (FDR-029) shows what could or should happen next: publish the work, fix what is failing, merge, archive. One click sets it in motion. People use it to move a workspace along without having to work out its state, or to phrase the same instructions again and again.

## Behavior

- While the first Git and pull request reads are pending, the sidebar can show the last known icon and PR number for an unchanged workspace. They are passive and identified as last known on hover. Only live data enables actions and contributes to attention counts. A result replaces the preview even when it clears the row. Previews expire after a day and disappear after 30 seconds if the connection fails.

- The action ribbon says where the checkout or pull request stands in a few words ("Changes to publish", "Checks failing", "Ready to merge", "Merged"), coloured by how that should feel, with a link to the pull request if there is one, and the actions right beside it as one unit.
- The actions follow from where the workspace's changes and its pull request stand. The most pressing one is shown as the main action at the far right; other actions sit to its left.

  | When                                                                                                     | Action           |
  | -------------------------------------------------------------------------------------------------------- | ---------------- |
  | The repository is on no forge Geordi knows, and there is uncommitted work                                | Commit           |
  | There is work the forge doesn't have, and no pull request                                                | Create PR        |
  | The pull request's checks are failing                                                                    | Fix errors       |
  | Changes were requested in review                                                                         | Address review   |
  | There is a pull request, and local work it doesn't have                                                  | Update PR        |
  | The pull request is an open GitHub draft                                                                 | Ready for review |
  | The pull request is open, its checks pass (or it has none), it is not a draft, and nothing above applies | Merge PR         |
  | The pull request is merged or closed, and a worktree is on its branch                                    | Archive          |
  | The pull request is merged or closed, and no worktree is on its branch                                   | Dismiss          |
  | The pull request is merged or closed, and there are uncommitted changes                                  | Continue         |

- When the base branch has known commits that the workspace does not contain, the ribbon offers **Sync** beside its next step. Detection uses the base branch as last fetched (or the parent branch for a child workspace). The action is not offered for completed work or a failed turn.
- Sync is done by Geordi itself where git can do it alone: no agent is at work in the workspace, the branches merge cleanly, and Git can preserve local edits. It fetches, then fast-forwards the branch, or makes a merge commit where the branch has commits of its own; it never rebases. In every other case it asks the agent to fetch, merge the base branch, preserve uncommitted work, resolve conflicts, and run checks; that message can be queued while the agent works.
- Most actions say something to the workspace's agent: the message appears in the conversation like any other, and the agent does the work. If the agent is busy, the message waits its turn (FDR-001).
- Outline shows a clock and **Queued** while an action waits. It cannot be requested twice. When the agent starts the action, the clock becomes a spinner.
- Before a queued branch or pull request action reaches the agent, Geordi checks the branch, pull request and available actions again. If the target changed or the action no longer applies, Team Chat marks the request as skipped and the next message can go ahead. For example, **Fix errors** is skipped when checks are running again or have passed. If a fresh answer is unavailable, the request stays queued for another check. Ordinary messages and retries keep their existing delivery rules.
- An action that has been asked for and is not done yet is shown as under way and can't be asked for twice.
- Ready for review marks the open GitHub pull request ready through the upstream forge. A forge error appears in the workspace.
- **Auto-merge** asks GitHub to merge the workspace pull request when its requirements pass. The action appears when GitHub allows it, the branch is published, and no fixes are pending. GitHub keeps the request through Geordi restarts. The ribbon shows **Checks running** while checks are pending. People with permission can select **Disable Auto-merge** while auto-merge is enabled.
- Merge PR is done by Geordi itself, through the upstream forge's API: without an agent turn. Merge PR and enabling auto-merge check the pending release plan first (FDR-007). It merges only a pull request that is at the very commit the workspace has, the one way the repository allows, or squashed where it allows several. If the forge refuses, its row says why.
- A clean workspace with no pull request offers a gray **Archive** button.
- A merged or closed pull request that no worktree is on offers a gray **Dismiss** button (FDR-029).
- Archive checks the workspace and its descendants. It opens a dialog only for active agents or unfinished Git work (FDR-001). It is also always available as a quiet button, not only when it is the obvious next step.
- Nothing is offered while Geordi doesn't know the workspace's changes (no daemon connected).
- Archive also names each pull request still open on other branches the workspace's worktree has been on, and isn't put forward while one is (FDR-024).
- A workspace whose own commits are all in the branch it started from, with no pull request to say so (an agent's work, merged by the agent that started it), stands as merged, and can be archived.
- **Next workspace needing attention** follows sidebar order, including folded work, and wraps around. It only navigates. It opens the question, failed conversation, failed checks or relevant pull request, even when the team has several. Review opens the next unread file, prioritizing files changed since viewing, or all changes when everything is viewed. Merging and sending instructions remain separate actions.
- **Needs attention** beside the repository picker counts workspaces with questions, problems or work ready for review or merge. Turn it on to see only those workspaces in repository order, including matches under folded goals. Each appears once. Previous and next workspace follow the filtered list, keeping your place as you clear items. Next unread uses the normal list and leaves the filter when it finds a workspace. Hiding the sidebar preserves the filter. Turning the filter off restores the original folds. Showing snoozed workspaces leaves the filter.
- A folded repository shows how many workspaces have questions, problems or work ready for review or merge. Each workspace counts once, with questions first. Snoozed workspaces never count. A working team counts only when it needs an answer. While a supervisor works, only questions from its children count. Expanding the repository removes its summary.
- Sidebar actions appear as compact icons that expand on hover or keyboard focus. A working agent’s Braille spinner takes priority over pull request problems, including conflicts and failed checks. A question remains available alongside ongoing work. When work stops, the row shows the current problem, a link to inspect a failed or interrupted turn, or the available action. Review opens the changed checkout and Ready opens the team’s pull requests. Reading the conversation clears the unread emphasis independently.
- Actions in progress use the same spinning arrows as the ribbon. The tooltip and accessible label name the action. The arrows stay visible when you move the pointer away and stay still with reduced motion. The Braille spinner takes priority over action icons whenever the agent is working, including during Sync. Commands an agent leaves running in the background after its turn do not count as work, so the row shows its standing again (FDR-029). It offers no Archive until they end, because archiving would end them.
- Every action has a status beside it. A pushed branch awaiting a pull request shows **Branch pushed** beside **Create PR**. A draft pull request shows **Draft** beside **Ready for review**, unless something more pressing is going on, such as running checks. When **Sync** is the only action and no pull request is known, the status is **Behind base branch**.
- An agent's turn that failed comes before everything else: the workspace says so, and offers to have the agent carry on. After a turn that was cut off from outside (FDR-001) it is called Resume, and repeats what the agent had not acted on yet. Either goes before messages that wait for the turn’s end, and only once however often it is clicked.
- While an agent is at work in the workspace, committing and opening or updating a pull request are not offered: the work is not done. One that was asked for before stays, shown as under way.
- Agents can read the same: the agent API's `workspace_status` tool (FDR-002) says how an agent's own workspace stands, or that of an agent it started, and what the next steps are, with the message each would send. Agents can't trigger actions through it: a step that is a message is work the agent can do itself, or ask of the agent it started; marking ready for review, merging and archiving stay with the person.

## Design Decisions

### 1. Actions are messages to the agent

**Decision:** An action sends a message to the workspace's agent instead of doing the thing itself.
**Why:** The agent knows the work: it writes the commit message and the pull request's description, finds out why a check fails, follows the repository's conventions. It also keeps one thread of history: everything that happened in a workspace is in its conversation.
**Exception:** Marking a draft ready, merging and archiving need no judgement, and a click on "Merge PR" should merge, not start a conversation about it. Geordi does those itself. So it does with Sync when Git can merge the branches and preserve local edits: that is one git command's worth of work, and an agent turn for it costs minutes. What Geordi leaves out there is what an agent would add: no checks are run afterwards, no hooks run, and the conversation doesn't mention it.
**Tradeoff:** An action costs an agent turn and is only as reliable as the agent. It needs agents that may push and use the forge's tools, which is why they run without permission prompts by default.

### 2. One next step, derived, not configured

**Decision:** Which actions appear is worked out from state by fixed rules, with one of them presented as the next step.
**Why:** The value is in not having to think about what state the workspace is in.
**Tradeoff:** The rules encode one way of working (branch, pull request, checks, review, merge). Teams that work differently can't change them yet.

### 3. What blocks a merge comes before merging

**Decision:** Merge is only offered when nothing else is: failing checks, requested changes and unpublished local work each take its place.
**Why:** Offering to merge next to "fix errors" invites merging something broken.
**Tradeoff:** Someone who wants to merge despite a failing check has to say so to the agent in their own words.

## Related

- **ADRs:** ADR-003, ADR-006, ADR-011, ADR-018
- **FDRs:** FDR-001, FDR-002

## Open Questions

- Letting people define their own actions and prompts.
