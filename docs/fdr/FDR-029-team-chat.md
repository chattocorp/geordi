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
- Each agent keeps the same robot avatar across branches. Working agents type on laptops in Work and above the message box. Their avatars also move in their activity tab and their latest message group. The animation stops while waiting for your answer or when you prefer reduced motion.
- The row above the message box shows one avatar per active session, including background tasks. Sessions of the same teammate sit together with matching avatars. Agents waiting for your answer stay visible and stop typing. Each avatar fades out when its session finishes. When everyone is idle, the row disappears. You can still open earlier conversations in Work. The row stays in place while you scroll or review a diff. You can scroll it sideways on small screens.
- Hover over an avatar above the message box to see the name, branch and pull request number when available. Select it to open that session’s conversation in a tab beside Team Chat, even when you are reviewing a different worktree. Selecting another member reuses that tab. Replies there go directly to that agent. Select Team Chat to return to your draft. Select a sender’s name in Team Chat to address them in the draft.
- Answer a team member’s question directly in Team Chat. The sidebar’s Answer link takes you to the question. Your draft stays in the message box. Only the session that asked receives your answer. The question and your answer stay together in the chat history. Questions addressed to the coordinator appear here only when forwarded to you.
- Select an avatar in Work to open that session’s conversation beside Team Chat. If an agent works on multiple branches, each card opens its own conversation. You can also switch worktrees in the agent tab. Open Terminal to use the selected checkout. Members sharing a checkout share its terminals. Use `@` in the composer to find everyone, including teammates who have not received an assignment.
- A new progress message appears for seven seconds above the agent at the message box. Only one thought bubble appears automatically. Two dots rise before the bubble opens. It fades away when the update expires. With reduced motion, it appears and disappears immediately. Hover over the agent or move keyboard focus to it in either location to see the same update. Escape dismisses the focused bubble.
- Work and Changes share one sidebar. Drag the divider beside the chat or focus it and use the arrow keys to resize the sidebar. This browser remembers the width. On a small screen, use the button in the title bar to switch between the main area and the sidebar.
- An agent can post during a turn. Only an explicit ping requests work. A name in prose and a finished turn do not wake teammates. Each agent can send up to three posts that address teammates across all its worktrees. A new message or question answer from the person resets the counts for that team. An answer from another agent leaves the counts unchanged. Public posts without recipients remain available. This limit stops circular pings and survives a restart.
- Work groups sessions by worktree from the start of an assignment. A card for research or planning shows its title, branch when known and participating agents. The first changes add file counts and a comparison. An open pull request groups matching checkouts on its card, even after the last push. A pull request can also have its own card without a checkout.
- The workspace sidebar shows the team's open pull requests across all its worktrees, including earlier branches. Select a single number to open its card. With several open pull requests, select the count to see Work. Conflicts, failed checks and requested changes take priority over running checks and ready pull requests. Actions such as Merge stay on each card.
- Geordi suggests Archive only when all team worktrees are done. Before archiving, it checks again for open pull requests, including drafts. Close or merge them first. If the check fails, you can retry later. Sharing a link alone does not block archiving.
- When a managed checkout changes branch, the conversation of the member who owns it shows the old and new names. This includes a rename. Git can also tell Geordi which branches the checkout visited between updates.
- Work marks additional Git worktrees it finds as **Unmanaged**, even if they have no pull request. You can see the path and branch, or that the checkout has a detached HEAD. If there is a matching open pull request, you can review it in the same card. Local diffs, terminals and agent sessions require a managed checkout.
- Each card shows the participating agents, with the owner first when known. All avatars fit across as many rows as needed. Idle agents are dimmed. A single active agent can show its latest tool or elapsed time. With several active agents, the card shows their count. A pending question takes priority. Hover over an avatar or focus it to see its update or details. Activity on another checkout does not animate a past author.
- Work shows the file and line counts for each comparison. If a worktree has no uncommitted changes or unpushed commits and all counts match the pull request, the counts appear only on the pull request. If unpushed commits or uncommitted edits account for the entire branch diff, the branch shows the totals once. Each row still opens its own comparison. A file changed in several unpushed commits counts once. Uncommitted files compare the working files with the latest local commit. Unpushed commits compare that commit with the last common commit on the remote branch, or with the branch’s fork point before its first push. History groups merged and closed pull requests and idle worktrees without changes. When an agent resumes work on a clean checkout, the card returns to the active list.
- Select a pull request to expand its card. Selecting it again folds it. Opening another closes the first. Long descriptions and checks scroll inside the card, with its actions above them. Review changes opens the Changes tab in the sidebar. The Work tab returns to the expanded card. A branch opens the file list directly. Switch between the pull request, the worktree, unpushed commits and uncommitted changes in the Changes toolbar. Local changes update as the agent works.
- When one current checkout matches an open pull request, the card shows the same action ribbon as a regular workspace. You can use every action without expanding the card. When available, Sync comes first and shows the incoming commit count. In a narrow sidebar the buttons wrap below the status. Opening the card keeps the ribbon in place. If the branch or revision no longer matches, the card shows the status without actions. You can still review a pull request with no clear checkout, without risking a change on the wrong branch.
- When a ribbon action asks an agent to do something, your request appears in Team Chat with the recipient and a link back to the pull request. The agent who opened it gets the request if they have a session in that worktree. Otherwise it goes to the worktree owner. Retry goes to the agent whose turn failed. A busy agent receives the request after its current turn. Sync adds a message only if Git needs help. Merging and other actions that Geordi handles directly leave the chat unchanged.
- Changes uses the same list and tree views as a regular workspace. The file list and combined diff follow the sections in `.geordi.yml`. Select a file or the combined diff to open a tab beside Team Chat in the main area. The message box stays below both tabs. Selecting another file reuses the diff tab.
- With an empty message box, a local diff selects the worktree owner. A pull request selects the owner of the worktree on its head branch. If no active worktree is on that branch, Geordi checks earlier branches in the Git reflog. If an agent on the matching worktree reports creating the pull request, Geordi selects that agent. If neither branch check gives a unique match, Geordi uses an explicit `created_pulls` report from `post_message` if available, then the lead. Sharing a link alone does not select an agent. Your explicit recipients take precedence for the next message.
- Select lines or use the plus beside a line to write a comment in the diff. Add comment or Cmd/Ctrl+Enter saves it to the message box. Escape cancels. Each pill shows the pull request number, when available, the file, lines and one recipient. Select the file to edit the comment in the diff, the name to change its recipient or × to remove it.
- Send groups comments by recipient and comparison. A local review or a pull request with one matching checkout goes to the recipient’s conversation in that checkout. If the branch changes or the pull request loses that match, the draft stays in the message box. You see all groups in the chat. Each session receives only its own reviews, including when it reads the chat later. If delivery stops partway through, the unsent comments stay in the message box.
- The names in your message select who gets extra text and images. Without a name, “Message to” shows the recipients of the comments. These go with the review if there is one group with the same recipient and the message has no other comparison attached. Otherwise they go in a separate chat message. Changing these recipients leaves the comments addressed as before.
- Typing, attaching an image or picking a recipient keeps the message addressed to the same people and comparison as you browse. You can still change recipients or remove the reference. Clearing or sending the draft restores the suggestion for the current view. Drafts in this tab retain comments, text, images, recipients and the comparison across reloads. If a file changes, the comment keeps its original lines. Each posted review reopens its own diff at the first commented file when available. All quoted lines remain in your chat even when the comparison is gone.
- Background tasks keep a session visible in Work and above the composer between turns. The workspace and composer stay active until the last task ends. You can still send messages.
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

**Decision:** Group agents by the worktree of each session (ADR-020). Show the card as soon as work begins. Group each open pull request with its current worktrees. Give each comparison its own totals and click target.
**Why:** You can follow research before the first edit and find the right conversation when one teammate works on several branches.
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
