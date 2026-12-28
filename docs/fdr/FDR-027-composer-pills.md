# FDR-027: Composer pills

**Status:** Active
**Last reviewed:** 2026-12-26

## Overview

You can link work in a message, the scratchpad, or a todo. Each reference appears as a compact pill where you put it. Messages can also contain file and folder references and long pasted passages.

## Behavior

- Type `#` to find issues and pull requests by number or title. Choose a pull request in this workspace’s outline to focus its row. Other links open the issue or pull request.
- Icons distinguish issues, pull requests, workspaces, and skills. Teammates have their own avatars on gold. Open issues and pull requests are green, merged pull requests purple, closed pull requests red, and closed issues muted.
- Hover over an issue or pull request to see its title and status. Pull request pills follow the latest status Geordi knows across workspaces. When no live status is available, they show the status saved in the Markdown link.
- In messages, a link an agent labels with only a kind and number, such as “PR #42”, is a pill with that number. Links with descriptive labels stay part of the sentence.
- Type `$` to find a listed workspace by title. Select its pill to open the workspace.
- Type `@` for a teammate or `/` for an available session skill or command. In Team Chat, picking a teammate also addresses the message to them. References in the scratchpad and todos do not send messages.
- Use the arrow keys to select a suggestion. Press Enter or Tab to accept it, or Escape to keep the text you typed. The agent receives Markdown links with the selected destinations.
- In a composer, `@` also finds files. You can keep writing on either side of the pill.
- Paste one path or several paths, one per line. Each gets a pill if all resolve to files or folders. In the desktop app you can also paste or drop files from the file manager when it supplies paths. Images stay in the preview row.
- Other pastes of 20 or more lines collapse into a pill with a line count. Shorter pastes and typed lines stay visible. Use Cmd/Ctrl+Shift+V to paste as plain text.
- Open a file or text pill to inspect it. Use × to remove a teammate. You can edit a pasted passage in the draft.
- Arrow keys step over a pill. Backspace after a pill selects it. Press Backspace again to remove it. You can undo and redo edits.
- Copying between composers keeps references and passages as pills. Teammate names paste as plain text so you can choose who receives the new message. Other applications receive plain text.
- Drafts, queued messages and sent messages keep the pills. The agent receives the full text in order.

## Design decisions

### 1. Keep references in the sentence

**Decision:** Each pill occupies its place in the text. Images keep their separate previews.
**Why:** The order matters when you compare files or explain several logs.
**Tradeoff:** To change a reference, replace the whole pill.

### 2. Require an exact match for paths

**Decision:** Check the entire pasted list before treating it as paths. Send only the references.
**Why:** Logs and commands often contain paths. A paste should never upload the referenced files.
**Tradeoff:** An unavailable path leaves the whole paste subject to the usual text rules.

### 3. Collapse only on insertion

**Decision:** Keep the original text and remember which parts you chose or pasted.
**Why:** A long message you wrote yourself should stay readable as written.
**Tradeoff:** Older messages remain plain text.

## Related

- **FDRs:** FDR-001, FDR-013, FDR-021, FDR-029
