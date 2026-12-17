# FDR-029: Team chat

**Status:** Experimental
**Last reviewed:** 2026-12-17

## Overview

Enable Team Chat under Settings → Experiments to try a shared discussion with several agents in one workspace. The experiment is off by default for the installation. Turning it off hides the choice for new workspaces. Existing teams continue to work. A regular workspace stays the default.

## Behavior

- With repository agents, the chat starts with one member per available role on the selected branch. The first available agent leads unless you choose another. Without configured agents you choose a model.
- In a new chat the configured roles share the lead’s worktree, including uncommitted changes. Existing sessions keep their checkouts.
- The lead can assign a second pull request to the same developer in a new worktree. The team can send the same reviewer to either worktree. Each member has one conversation per worktree and can work on both branches at once. A direct ping without a worktree goes to the original conversation.
- Within the repository, agents assign work to existing team members. They can start an agent in another repository they can access. That agent works in a separate workspace and reports to the agent that started it. Existing chats keep all their members.
- The lead receives messages by default. Type `@` to see the team with their avatars. As you type, matching files appear below matching teammates. A path such as `@src/` searches only files. Choose a result with Enter, Tab or a click.
- Each teammate you choose becomes a removable `@name` pill in the message. You can address several teammates. Selecting a file, pasting a name or dismissing a suggestion leaves the recipients unchanged. When you remove the last name, the composer shows the default recipient again.
- The empty composer shows the lead’s suggested follow-up when the lead is idle and the only recipient. Other agents can still be working. Click to send, or press Tab or select the pencil to edit. Images and review comments hide the suggestion.
- You see handoffs between teammates in order, including the first assignment and direct follow-ups in existing chats. A queued message appears when it reaches the recipient. Each handoff shows the sender, recipients and a short summary. Expand it to read the full message. If the sender did not supply a summary, the first line serves as a preview. Your messages and public replies stay open.
- When agents catch up with `read_chat`, they see public posts and addressed posts their current session sent or received. Direct assignments and follow-ups stay in the recipient’s conversation and your timeline. This applies to the lead too. Your message with no explicit recipient or comparison starts a turn for the lead and remains available to the team. A line comment only goes to its recipient. This filters chat context. Repository agents retain their existing ability to inspect individual workspace conversations (FDR-002).
- A ping appears as a pill around the recipient’s @name in the message. Recipients who do not appear in the text stay beside the sender’s name.
- Names give agents distinct, repeatable robot avatars. Working agents tilt their heads, glance around and blink in the team grid, their activity tab, their latest message group and the Work card for their current checkout. In the Team pane, the agents sit side by side. The grid fits more agents in each row as the pane widens. A crown marks the lead. A branch count shows when a teammate works in several worktrees. Working agents type on laptops. The short label below a name shows the current tool, elapsed time or model. A question replaces that label when an agent needs an answer. When there is no progress note, hover over the agent or move keyboard focus to it for details, including the role, the full tool label and the branches. The animation stops while waiting for your answer or when you prefer reduced motion.
- The row above the message box shows one avatar per active session, including background tasks. Sessions of the same teammate sit together with matching avatars. Agents waiting for your answer stay visible and stop typing. Each avatar fades out when its session finishes. When everyone is idle, the row disappears. You can still open earlier conversations from Team. The row stays in place while you scroll or review a diff. You can scroll it sideways on small screens.
- Hover over an avatar above the message box to see the name, branch and pull request number when available. Select it to open that session’s conversation in a tab beside Team Chat, even when you are reviewing a different worktree. Selecting another member reuses that tab. Replies there go directly to that agent. Select Team Chat to return to your draft. Select a sender’s name in Team Chat to address them in the draft.
- Answer a team member’s question directly in Team Chat. The sidebar’s Answer link takes you to the question. Your draft stays in the message box. Only the session that asked receives your answer. The question and your answer stay together in the chat history. Questions addressed to the coordinator appear here only when forwarded to you.
- Team lists every configured member once, including those waiting for their first assignment. Select a member to open their conversation. If they work on several branches, select a worktree in the agent tab to see that conversation. Open Terminal to use the selected checkout. Members sharing a checkout share its terminals.
- A new progress message appears for seven seconds above the agent in both the Team pane and the row above the message box. Each shows one thought bubble at a time so updates do not shift the chat or the avatars. Two dots rise before the bubble opens. It fades away when the update expires. With reduced motion, it appears and disappears immediately. Each session in the row has its own update. Hover over the avatar or focus it with the keyboard to read the same update again. The text and size of the bubble stay the same. Escape dismisses the focused bubble.
- Work and Team use the same pane tabs and fold arrows as a regular workspace. Their contents scroll independently. You can fold one pane to its tab bar and open it again with the arrow or a tab. When there is no work, Team takes the whole sidebar. Drag the divider beside the chat or the one between Work and Team, or focus a divider and use the arrow keys. Work and Changes share one sidebar width. This browser remembers the width, the height split and the folded pane.
- An agent can post during a turn. Only an explicit ping requests work. A name in prose and a finished turn do not wake teammates. Each agent can send up to three posts that address teammates across all its worktrees. A new message or question answer from the person resets the counts for that team. An answer from another agent leaves the counts unchanged. Public posts without recipients remain available. This limit stops circular pings and survives a restart.
- Work shows one card for a worktree with changes, a pull request, or both together. When an open pull request matches a current checkout, its card keeps the branch visible even after a push. An empty checkout without a pull request stays hidden.
- The workspace sidebar shows the team's open pull requests across all its worktrees, including earlier branches. Select a single number to open its card. With several open pull requests, select the count to see Work. Conflicts, failed checks and requested changes take priority over running checks and ready pull requests. Actions such as Merge stay on each card.
- Geordi suggests Archive only when all team worktrees are done. Before archiving, it checks again for open pull requests, including drafts. Close or merge them first. If the check fails, you can retry later. Sharing a link alone does not block archiving.
- When a managed checkout changes branch, the conversation of the member who owns it shows the old and new names. This includes a rename. Git can also tell Geordi which branches the checkout visited between updates.
- Work marks additional Git worktrees it finds as **Unmanaged**, even if they have no pull request. You can see the path and branch, or that the checkout has a detached HEAD. If there is a matching open pull request, you can review it in the same card. Local diffs, terminals and agent sessions require a managed checkout.
- Avatars show the owner and teammates who have started work in that checkout. The first three appear on the card. Hover over the remaining count to see the other names. A pull request without a checkout shows its assigned agent when known.
- Work shows the file and line counts for each comparison. If a worktree has no uncommitted changes or unpushed commits and all counts match the pull request, the counts appear only on the pull request. If unpushed commits or uncommitted edits account for the entire branch diff, the branch shows the totals once. Each row still opens its own comparison. A file changed in several unpushed commits counts once. Uncommitted files compare the working files with the latest local commit. Unpushed commits compare that commit with the last common commit on the remote branch, or with the branch’s fork point before its first push. History groups merged and closed pull requests.
- Select a pull request to expand its card. Selecting it again folds it. Opening another closes the first. Long descriptions and checks scroll inside the card, with its actions above them. Review changes opens the Changes tab in the upper pane. The Work tab returns to the expanded card. A branch opens the file list directly. Switch between the pull request, the worktree, unpushed commits and uncommitted changes in the Changes toolbar. Local changes update as the agent works.
- When one current checkout matches an open pull request, the card shows the same action ribbon as a regular workspace. You can use every action without expanding the card. When available, Sync comes first and shows the incoming commit count. In a narrow sidebar the buttons wrap below the status. Opening the card keeps the ribbon in place. If the branch or revision no longer matches, the card shows the status without actions. You can still review a pull request with no clear checkout, without risking a change on the wrong branch.
- When a ribbon action asks an agent to do something, your request appears in Team Chat with the recipient and a link back to the pull request. The agent who opened it gets the request if they have a session in that worktree. Otherwise it goes to the worktree owner. Retry goes to the agent whose turn failed. A busy agent receives the request after its current turn. Sync adds a message only if Git needs help. Merging and other actions that Geordi handles directly leave the chat unchanged.
- Changes uses the same list and tree views as a regular workspace. The file list and combined diff follow the sections in `.geordi.yml`. Select a file or the combined diff to open a tab beside Team Chat in the main area. The message box stays below both tabs. Selecting another file reuses the diff tab.
- With an empty message box, a local diff selects the worktree owner. A pull request selects the owner of the worktree on its head branch. If no active worktree is on that branch, Geordi checks earlier branches in the Git reflog. If an agent on the matching worktree reports creating the pull request, Geordi selects that agent. If neither branch check gives a unique match, Geordi uses an explicit `created_pulls` report from `post_message` if available, then the lead. Sharing a link alone does not select an agent. Your explicit recipients take precedence for the next message.
- Select lines or use the plus beside a line to write a comment in the diff. Add comment or Cmd/Ctrl+Enter saves it to the message box. Escape cancels. Each pill shows the pull request number, when available, the file, lines and one recipient. Select the file to edit the comment in the diff, the name to change its recipient or × to remove it.
- Send groups comments by recipient and comparison. A local review or a pull request with one matching checkout goes to the recipient’s conversation in that checkout. If the branch changes or the pull request loses that match, the draft stays in the message box. You see all groups in the chat. Each session receives only its own reviews, including when it reads the chat later. If delivery stops partway through, the unsent comments stay in the message box.
- The names in your message select who gets extra text and images. Without a name, “Message to” shows the recipients of the comments. These go with the review if there is one group with the same recipient and the message has no other comparison attached. Otherwise they go in a separate chat message. Changing these recipients leaves the comments addressed as before.
- Typing, attaching an image or picking a recipient keeps the message addressed to the same people and comparison as you browse. You can still change recipients or remove the reference. Clearing or sending the draft restores the suggestion for the current view. Drafts in this tab retain comments, text, images, recipients and the comparison across reloads. If a file changes, the comment keeps its original lines. Each posted review reopens its own diff at the first commented file when available. All quoted lines remain in your chat even when the comparison is gone.
- A teammate can finish a turn while a test or another task keeps running. When the agent reports that work, the team tile shows Background between turns. Hover over the tile to see the task count. The workspace and composer stay active until the last task ends. You can still send messages.
- If an agent finishes a direct user request in silence, the chat links to its activity.

## Design decisions

### 1. Separate posting from finishing

**Decision:** Agents choose what to publish. A final reply stays in the activity log.
**Why:** Several agents can work concurrently without flooding the discussion or waking one another on completion.
**Tradeoff:** An agent may forget to share its answer.

### 2. Group agents in one repository

**Decision:** Give the configured team one checkout by default. Give each member a separate session for each checkout they use (ADR-020).
**Why:** Developers and reviewers see the same files without copying commits between branches. Reusing the same team across branches keeps each role easy to identify.
**Tradeoff:** Agents must coordinate edits in one checkout. When assigning work on a new branch, the lead must include the context the new session needs.

### 3. Keep the published and local changes together

**Decision:** Group each open pull request with its current worktrees. Give each comparison its own totals and click target.
**Why:** You can see what has reached the pull request and what the team is still changing.
**Tradeoff:** The same file can appear in several comparisons. Adding their counts would count it more than once.

### 4. Address comments when you write them

**Decision:** Each comment starts with the agent responsible for that comparison. The lead receives comments when the owner is unclear.
**Why:** You can review several pull requests in one pass. Each agent gets the relevant lines directly, without waiting for the lead to delegate.
**Tradeoff:** One send can produce several posts in your chat.

### 5. Show work created outside Geordi

**Decision:** Look for linked worktrees in the registered repository. Include those inside a team checkout and destinations identified in successful `git worktree add` commands from its sessions. Use the branch names from these commands to look for pull requests even after a temporary checkout is gone.
**Why:** An agent can create and remove a worktree between updates. Other people and teams can also have worktrees in the same repository. Listing them all would mix their work into the chat.
**Tradeoff:** A script can hide the destination or remove the checkout before Geordi sees it. A command in a transcript can suggest a branch for review, but cannot authorize access to a directory.

## Related

- **ADRs:** ADR-004, ADR-009, ADR-010, ADR-014, ADR-020
- **FDRs:** FDR-002, FDR-003, FDR-016, FDR-023, FDR-024, FDR-026
