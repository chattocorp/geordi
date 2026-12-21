# FDR-028: Copy conversation

**Status:** Active
**Last reviewed:** 2026-12-21

## Overview

You can give another agent the history of a discussion or take it to another application. Each conversation tab supplies its own copy.

## Behavior

- Right-click a conversation tab and choose **Copy conversation**. This also works for a tab in the background, a delegated agent or a native subagent. An empty conversation has nothing to copy.
- In Team Chat, copy the main tab for the lead conversation and public posts in order. Include the short handoff shown in chat and keep the full assignment and its replies in their thread. Count a delivered post only once.
- Right-click **Thread** and choose **Copy thread** for the assignment, replies and follow-ups. On an agent tab, **Copy conversation** takes only the open session or native subagent. Archived conversations remain available.
- The workspace command palette offers the copy action for the open conversation or thread.
- The tab confirms the copy or reports a clipboard failure.
- The copy includes the title, message count and speakers in chronological order. It keeps sent messages, questions, answers and final replies, including code blocks and long passages. An image attachment gets a text placeholder.
- Progress updates, tool calls, internal notes, drafts and queued messages stay out. A running turn contributes messages and questions already exchanged. Its final reply is available once the turn ends.
- Paste in another composer to get one conversation pill. Write your instructions alongside it and send when ready. Cmd/Ctrl+Shift+V pastes the Markdown for editing.
- Open a conversation pill in a workspace to read it in a file tab in the main content area. Switch between the chat preview and the Markdown source, or copy it again. Opening the same snapshot focuses its tab.
- The tab lasts for this workspace visit. Reopen it from the pill after a reload. Outside a workspace the preview opens in a dialog.
- Other applications receive plain Markdown. Nothing is sent to another agent by copying.

## Design decisions

### 1. Copy the selected tab

**Decision:** Each tab has its own action, even when another tab is active.
**Why:** You can keep your place in the destination draft and copy directly from a neighbouring tab.
**Tradeoff:** To include another conversation you must copy it separately.

### 2. Keep the actual words

**Decision:** Copy the full discussion as a snapshot without summarising it. Leave out operational activity and image data.
**Why:** The reader can see exact instructions and decisions. The copy works outside Geordi.
**Tradeoff:** Long conversations can consume a large part of the next agent's context. You must attach any needed images separately.

## Related

- **FDRs:** FDR-001, FDR-010, FDR-027
