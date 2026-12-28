# FDR-023: Reviewing a workspace's changes

**Status:** Active

**Last reviewed:** 2026-12-28

## Overview

The person reads what an agent changed and answers it the way people answer each other's code: with comments on lines. The comments are collected while reading and go to the agent together as one message. Each file can also be marked as viewed, so that after the next turn only what changed again needs reading.

## Behavior

### Display

- Changes highlights the row for the visible file diff in the selected workspace or pull request scope.
- The Wrap lines button in the tab bar applies to all text shown in the diff. File diffs, combined diffs and turn changes share the same preference in this browser.

### Comments

- Review tools work in Workspace changes and in the workspace's pull request (FDR-024). You can comment on any lines shown in the pull request's diff without switching branches.
- In a diff (a file's tab, or the combined diff in Changes), hovering a line shows a small button in the gutter. Clicking it, or selecting a range of lines, opens a comment box under the last line of the range.
- Comments can go on added, removed and unchanged lines. A range can include both old and new lines.
- Cmd/Ctrl+Enter adds the comment and Escape discards it. Added comments show under their lines as quiet cards. Each card can be edited or removed.
- In Team Chat each unsent card says **Draft**. A bar below the diff counts draft comments across files and comparisons. **Send feedback** focuses the message box beside the review or shows it below the diff if chat is hidden. You can check recipients, add instructions and send, or hide the box and keep reading. Sending keeps the review open.
- Added comments are a draft. They appear in the composer as one attachment, "3 comments", next to any images. The list identifies each comment's pull request. Selecting a comment opens its file's diff with the comment in view, even after you switch between Workspace changes and the pull request.
- The draft goes out with the next message the person sends, through the composer as usual: before the agent's turn, steering a working agent, or queued (FDR-001). The message can also consist of the comments alone.
- The agent receives each comment as Markdown with the file and line range, the quoted lines, and the comment. Comments on pull requests also include the pull request number and source branch when available.
- Once sent, the cards disappear from the diff. The comments now live in the conversation.
- A draft survives reloading the page and switching workspaces, in this browser. If a commented line changes before the draft is sent, the card says so ("The lines have changed"). A comment whose lines are no longer in the pull request's diff is shown below that diff. The comment still goes out with its original quote.

### Moving between files

- The toolbar shows which changes you are reviewing and the branch and target when known. It offers the same comparisons as the Changes pane. Switching between the pull request, worktree, uncommitted changes and unpushed commits opens the combined diff because a file can be absent from the new comparison.
- **Open file** in a combined diff opens just that file. **All changes** returns to the combined diff. Neither action changes viewed marks.
- In Team Chat the review toolbar stays above the diff as you scroll. Select the path or **All changes** to search the changed files and switch between a file and the combined diff. The list identifies viewed files.
- Previous and Next follow the Changes list or tree order, including files inside folded groups. Neither marks a file. The position counts all files and the arrows stop at either end.
- Once you mark a file, the Changes row in Outline shows how many files you have viewed out of those you can mark.

### Viewed files

- In Outline, **Review** opens the combined diff. **Resume review** opens the first unread file you can mark, in the order shown in Changes. If a previously viewed file has changed, **Review updates** takes priority and opens the first such file. The file picker labels these files **Updated**.
- When every file you can mark is viewed, **Reviewed** opens the combined diff again. This records your reading progress only. It has no effect on pull request approval.
- Every changed file can be marked as viewed: with the checkbox on its row in Changes (faint until you point at the row or tick it), on its heading in the combined diff, or with the Viewed button in the review toolbar.
- When you mark a file with the Viewed button in its diff tab, the tab opens the next unviewed file in Changes order. It goes back to the start of the list if needed and skips files that cannot be marked. The diff stays open when all eligible files have been viewed or when you clear a viewed mark.
- A viewed file's row goes faint (`faint`), and its part of the combined diff folds away.
- Review marks are available regardless of how many files changed. Symbolic links cannot be marked. A file cannot be marked while its diff reloads because the new version is not yet on screen.
- When the file changes again, or the branch its changes are compared with does, the mark goes away by itself, and the file reads as unread.
- Each pull request keeps its own viewed marks in this browser. A pull request's marks follow its file diffs, so a change to an unrelated file can leave them in place.

## Design decisions

### 1. Comments go to the agent as a message

**Decision:** A review is a message in the conversation, sent through the composer. It is not a new kind of record and has no thread of its own.
**Why:** The conversation already reaches the agent, steers it, queues for it and is kept in the event log (ADR-001). Every agent can read Markdown, so neither the agent nor the forge needs a new tool, and the review stays where the rest of the work is discussed.
**Tradeoff:** Comments can't be replied to or resolved one at a time. The agent answers them in its reply, as a whole.

### 2. Threads, replies and resolving are left out

**Decision:** There is no comment thread on a line, no reply to one and no "resolved".
**Why:** Threads would be a second conversation beside the first, with its own state to keep and show. Geordi is opinionated (`CLAUDE.md`): one place to talk to the agent.
**Tradeoff:** A long back-and-forth about one line happens in the conversation, where the line is quoted, not on the diff.

### 3. The draft is the browser's, not the event log's

**Decision:** Unsent comments and viewed marks are kept in this browser, like a window's arrangement.
**Why:** Neither changes anything until it is sent, and neither is of interest to the agent or to another window. Only what was sent is part of the workspace's history.
**Tradeoff:** A draft started on one machine can't be finished on another.

### 4. A comment carries the lines it is about

**Decision:** Each comment quotes its lines when it is written and sends that quote, in addition to the path and line numbers.
**Why:** The agent may change the file between writing and sending the comment, and line numbers alone would then point at the wrong code. With the quote, the agent knows what was meant, and the person sees when the lines have moved on.
**Tradeoff:** Long ranges make long messages. The quote is trimmed past a few dozen lines.

### 5. Viewed means this version

**Decision:** A viewed mark is for the file as it was when it was marked, and a new version clears it.
**Why:** The point of marking is to read only what is new after the next turn. A mark that outlived a change would hide exactly that.
**Tradeoff:** A trivial change by the agent (a reformatting) also clears the mark.

### 6. The daemon gives each file a version, without reading it

**Decision:** With a workspace's changes, the daemon gives each file a version made from what the file system says of it (size, modification time, inode) and from the commit the changes are compared with. A deleted file's version is that commit's alone. A mark is kept with that version, and a control that marks a file is held back while its diff is loading again, so that only what is on screen is marked.
**Why:** The Changes list must tell a viewed file from a changed one at a glance, and the browser never sees the files until a diff is opened. Reading every file to hash it would mean reading files an agent controls on every refresh, which is slow and a way in for a planted link or a file still being written. Metadata changes whenever the content does, costs one look at each file, and never follows a link. The base commit belongs to it as well, since the file's old side (and so what was reviewed) changes when that does.
**Tradeoff:** Saving a file unchanged, or merging the base branch in (which moves the commit the changes are compared with), clears marks that could have stayed.

### 7. Pierre's own interactions

**Decision:** The gutter button, the line selection and the cards come from the diff viewer's own support for them (`@pierre/diffs`: line selection, gutter utility and line annotations). The cards are drawn with the design system's components.
**Why:** The viewer already knows its lines, sides and expanded context. Annotations are placed in the page's own DOM, not in the viewer's shadow root, so the cards take our tokens and utilities (ADR-005).
**Tradeoff:** Comments are limited to what the viewer can select: whole lines, not parts of a line.

## Related

- **ADRs:** ADR-001 (event sourcing), ADR-005 (design system), ADR-010 (turns, steering)
- **FDRs:** FDR-001 (workspaces: the composer, steering and queueing), FDR-003 (workspace actions), FDR-024 (goals with pull requests)

## Open questions

- Commenting on a turn's own changes (the files a turn touched, shown in the conversation), not only on the whole branch.
- Sending the same draft to the pull request as a review (ADR-018) as a second, deliberate choice once there is one.
- Whether sent comments should come back to the diff, read from the conversation, while their lines are unchanged.
