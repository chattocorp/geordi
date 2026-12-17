# FDR-027: Composer pills

**Status:** Active
**Last reviewed:** 2026-12-16

## Overview

You can refer to files, folders and skills and paste long passages in a prompt or reply without losing sight of your instructions. Each reference or passage appears as a compact pill where you put it.

## Behavior

- Choose a file with `@` or an available skill or command with `/`. In Team Chat, `@` also offers teammates (FDR-029). You can keep writing on either side of the pill.
- Paste one path or several paths, one per line. Each gets a pill if all resolve to files or folders. In the desktop app you can also paste or drop files from the file manager when it supplies paths. Images stay in the preview row.
- Other pastes of 20 or more lines collapse into a pill with a line count. Shorter pastes and typed lines stay visible. Use Cmd/Ctrl+Shift+V to paste as plain text.
- Open a file, skill or text pill to inspect it. Use × to remove a teammate. You can edit a pasted passage in the draft.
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

- **FDRs:** FDR-001
