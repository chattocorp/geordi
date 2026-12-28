# FDR-021: The workspace scratchpad

**Status:** Active

**Last reviewed:** 2026-12-29

## Overview

Every workspace has a scratchpad: a page of Markdown beside the conversation, for notes and todos on the work. It is a file in the worktree, `.context/scratchpad.md`, which the person writes in the app and the agent on disk.

## Behavior

- New workspaces show Changes first. When a scratchpad file appears, the Scratchpad tab opens beside the conversation.
- You can close the Scratchpad tab or drag it to another pane. An open tab stays in its pane when you return to the workspace. If you close it, it stays closed until you open it with the notepad button or the command palette. Those actions select the tab in its current pane if it is already open.
- Edit formatted text directly. Markdown shortcuts turn text into headings, lists and code as you type. You can paste Markdown and edit tables in place. Tab moves between cells and adds a row at the end. Enter breaks a line inside a cell.
- A list item that is longer than a line wraps beside its mark, not back under it, at every depth.
- Enter carries a list on, and Backspace takes its mark away again. A task's `[ ]` shows as a checkbox, and a click ticks it.
- What is typed is written to the file shortly after the last key, when the editor is left, and when the page is. The file is made with the first thing written.
- When the file changes on disk, the editor shows it within a moment, in every window that has the workspace open. Agents are told of the file and what it is for (`instructions.ts`).
- If the file changes while you have unsaved edits, autosave pauses. The text on disk appears above your editable draft. You can copy changes into your draft and choose **Replace file**, or **Discard draft** to use the file. If the file was removed, choose **Recreate file** to save your draft. Closing the Scratchpad tab keeps the draft in this window until you resolve the conflict.
- In Team Chat (FDR-029) the team shares one scratchpad: the lead's, a tab beside Outline in the sidebar. The notepad button at the right of the tab bar opens it. It appears when the file does, and when someone writes in it while it is closed, it opens again in front. Closing it hides it until then. Like other tabs there, you can drag it into the main area or dock it below Outline.
- Every member of the team is told the scratchpad's absolute path, in the lead's worktree, also when working in another worktree or repository. Their sessions may write its `.context` folder in every permission mode.
- Git ignores the scratchpad. Archiving keeps the final notes with the conversation. Select **Scratchpad** beside **Restore** to read them. Empty scratchpads have no button.
- Restoring the workspace puts the notes back in the worktree. Geordi stops if it cannot keep the notes or would overwrite a different scratchpad. Deleting the archived workspace for good also deletes the saved notes (FDR-014).

## Design decisions

1. **One rich text editor.** You can read and edit the same formatted document, including tables, in a narrow pane. The agent still works with Markdown. Saving can change spacing and list markers, flatten HTML and discard comments. Agents are asked to use simple Markdown, keep tasks and ordinary lists separate and put code blocks outside lists.
2. **One copy at archive time.** While you work, both you and the agent edit the same Markdown file. Geordi keeps the final text with the conversation before removing the worktree, so you can read the notes without restoring the branch. A team shares the lead’s copy. Geordi keeps no history of individual edits.
3. **Check the file before saving.** Two editors can start from the same notes, and an agent can write between keystrokes. Geordi compares the file with the version the draft started from, including whether the file existed. If the file changed, you decide which edits to keep. Replacing the file checks again against the version you saw.
4. **A team's notes are its lead's.** A team works towards one goal across several worktrees, so it has one scratchpad, in the worktree that lives as long as the workspace. Sessions elsewhere get its absolute path from the daemon, which alone knows where worktrees are, and may write its `.context` folder, never one that leads outside that worktree. The cost: agents write to a folder outside their own checkout.
5. **Hierarchy without size.** Headings are heavier, not bigger: the design system's four sizes hold here too (ADR-005).

## Related

- ADR-003, live daemon channels
- ADR-005, design system
- FDR-001, workspaces
- FDR-029, team chat
