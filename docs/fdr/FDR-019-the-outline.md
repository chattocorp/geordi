# FDR-019: The outline

**Status:** Retired
**Last reviewed:** 2026-12-03

Retired on 2026-12-03. The sidebar now shows workspace groups and delegation trees (FDR-016). This record documents the former behavior for event replay (ADR-019).

## Overview

The outline is Geordi's main artifact: one tree of items in which the person groups and follows their work. An item is a line of text. It can have a workspace attached, which makes it a piece of work with an agent. Without one, it is a folder, which groups workspaces. It extends FDR-016: the outline is still the chain of command, but it is no longer made of workspaces only.

For a while a workspace had todos too: items under its own, which the person and its agent kept as a checklist, in a Plan window. They are gone (decision 11). It replaces FDR-016's grouping by repository; who supervises whom stays as FDR-016 decided.

## Behavior

### Items

- Every entry in the outline is an item: a line of text.
- An item can have a workspace attached. Its text is then the workspace's name: renaming the workspace, by the person or by its agent, changes the item, and the other way round.
- Folders nest freely, among each other and at the top. Under a workspace are its child agents only: no folder is written or moved there.
- What is left of workspaces' todos is not shown. A workspace that was filed under one shows right under the workspace that supervises it.

### Editing

- The outline is edited like any outliner: Enter is done with a line (it saves its text, and writes no new one), Tab and Shift-Tab indent and outdent (never under a workspace's row, by Tab or by dragging), Alt with the arrows moves an item, Escape takes back what was typed. Up and down go from row to row. Rows can also be dragged (FDR-016). Enter and Backspace are where it is not like an outliner (since 2026-11-30): Enter used to write a new item below, and Backspace to remove an empty one. A folder is not a line of notes, and an empty one made or lost by a stray key was worse than reaching for the last line or the menu.
- The outline's last line starts a new item at the end of it: "New folder". A row is its sign and its text; a folder's has a magnifying glass at its end while it is pointed at, to zoom into it, and nothing else to click. A row with something under it folds from its sign, which turns into an arrow while it is pointed at, as a repository heading does. There is no gutter beside the rows, so the sidebar's width goes to their titles. Adding under a row, removing it and zooming into it are in its menu and its keys.
- The menu of an item offers adding a folder under it, and removing it, with the folders in it. The workspaces in it, in use or archived, take its place with what is under them: removing a folder never loses work, and an archived tree is restored as it was. Where folders or workspaces in use are in it, shown or not, the person is asked first and told what happens; a folder with nothing in it, or only archived workspaces, goes at once.
- An item's menu shows the keys that do the same beside its entries.
- An item's text is saved when you leave the line or press Enter.
- An item's text is one line, however long: in the sidebar a long one is cut short, as it is a map to find things in, read at a glance. A folder's sign is a folder; a workspace's, its repository's picture.
- "Show only what is active" hides inactive workspaces. Turn it off to see them again. Folders remain visible in both modes.

### Workspaces in the outline

- A workspace always has an item of its own, made with it. A folder never becomes a workspace.
- A workspace's supervisor is the workspace of the nearest item above its own that has one. Items without a workspace pass authority through (FDR-016). An item at the top, or under items without workspaces only, reports to the person.
- Archived workspaces are available in Archive. They keep their outline placement for restoration, including within a folder or under a workspace still in use. A workspace still in use under an archived one is listed at the top.
- An active workspace stays visible with its ancestors when an ancestor is inactive. The workspace on screen stays visible until you leave it.
- The workspace's repository shows as the item's icon. The repository filter stays: it shows that repository's workspaces with what is above and under them, the repository's own folders, and the folders of no repository that have nothing in them, so that a folder written while it is on shows.

### Workspaces in no folder, by repository

- At the top of the sidebar, the workspaces filed in no folder are grouped under their repository's heading (decision 12), each with its whole tree, in their order in the outline. A child in another repository stays under its parent. The repositories come by name. The folders follow below.
- A heading folds its repository away, starts a new workspace in it, and writes a new folder in it (decision 13). A repository's folder holds anything, also another repository's workspaces, and shows in that repository's group wherever it is at the top. A folder across repositories is written with the outline's last line, "New folder".
- A folder dropped at the top of a repository's group belongs to that repository, and one dropped among the folders below belongs to none. A folder under another item belongs to none: it goes where its top item goes. A folder of a repository that was removed is one across repositories.
- Dragging works across all of it. A workspace dropped on another, in any repository's group, goes under it. One dropped in a folder is filed there. One dropped at the top level of its own repository's group, or between folders, is in no folder again.

### New workspaces

- A workspace the person starts on no item (from New workspace) is put at the top of the outline, first, under its repository's heading. From there it is filed: dragged, or moved with the keys, to where it belongs. What an agent starts is under that agent.
- In a workspace, Cmd-Shift-M (Ctrl-Shift-M) asks where to move it: a list of the outline's items to search, with the way down to each beside it, and the top of the outline. It goes under the one chosen, as its last, and that item unfolds. The same is in the command palette ("Move this workspace under…").

### Zooming

- Any item, any workspace and any repository's group can be zoomed into: with Cmd-click on its row or heading (Ctrl-click elsewhere; a workspace's too, rather than opening it), from its menu ("Zoom in"), or with Cmd-. (Ctrl-.) on its row. A folder's row and a repository's heading also have a magnifying glass at their end, which shows while they are pointed at. Its branch is then all the outline shows, under the item itself as a heading, with a magnifying glass in the same place that goes back to where it was zoomed into before, as Back does (one level up, where that isn't known, as after a reload); the whole way down is in the row's tooltip. Cmd-Shift-. zooms out one level.
- Zoomed in, the outline is edited as ever: the last line writes under the item zoomed into.
- From an open workspace, Cmd-. (Ctrl-.) zooms the sidebar into the worktree on screen and opens the sidebar if it is hidden. When that worktree is the zoom root, the same shortcut restores the previous outline or goes up one level if the previous zoom is unknown. A focused outline row or repository heading takes precedence. The command palette offers the same action.
- Zoomed into a workspace, the workspaces under it show. Zoomed into a repository's group, only that group shows, under the repository's name: its unfiled workspaces and its folders, with a last line that writes a new folder in it. That differs from showing a repository alone, which keeps that repository's workspaces in folders across repositories too.
- The previous and next workspace keys go through what the sidebar shows, zoomed in or not.
- Zooming in or out is a step in the page's history: Back zooms out again, Forward back in. Going to another page keeps the zoom.
- Where it is zoomed into is a preference of this browser, as what is folded. Where that item is gone, the whole outline shows again.

## Design Decisions

### 1. One kind of entry: the item

**Decision:** Folders and work under way are both items. A workspace is attached to an item, never an entry of its own (ADR-016).
**Why:** One thing to store and to edit. Workspaces with fields left empty (projects, FDR-012) taught us what the alternative costs.
**Tradeoff:** The workspace's place in the tree, and its parent, move from the workspaces domain into the items domain, and everything that read them there has to change.

### 2. A workspace's name is its item's text

**Decision:** One value, kept on the item, shown as both.
**Why:** Two names for the same row would drift apart, and the outline must read as the work.
**Tradeoff:** An agent naming its workspace rewrites a line the person may have written.

### 4. The outline before repositories

**Decision:** The sidebar shows one outline, with each workspace's repository as its icon. Grouping by repository is dropped.
**Why:** Items need not belong to a repository, and a tree is one piece of work across repositories (FDR-016).
**Tradeoff:** People who found their work by repository lose the headings; the repository filter remains. Grouping came back as a second view (decision 12).

### 5. Saving on leaving a line

**Decision:** An item's text is recorded on Enter or when the line loses focus, not per keystroke.
**Why:** Every edit is an event (ADR-001); typing must not flood the log or other viewers.
**Tradeoff:** Text being typed is not live for other viewers or agents until the line is left.

### 9. Zooming is a view, not a page

**Decision:** Zooming narrows the outline where it is, and is remembered in the browser. It is a step in the history (shallow routing, as showing a window is), with no URL and no page of its own.
**Why:** An outline is worked on in one place; zooming is how one keeps a long one manageable there, as in any outliner. A page would be a second outline to keep in step with the first.
**Tradeoff:** A zoomed view can't be linked to or opened in another tab; Back steps through zooms before it leaves the page; and the sidebar stays narrow while zoomed. A full-width page may still come (see Open Questions).

On 2026-11-30 zooming was removed with item notes, as one way too many to narrow the outline; it came back the same day, and for repository groups too. Notes stayed out: a `note` on `item.edited` from then is read, and nothing follows.

### 10. No Inbox

**Decision:** New workspaces land at the top of the outline, first, with no heading of their own. For a short while there was an Inbox, a place at the top they landed in; events from then (`inbox` on `workspace.created`, `inbox` as a parent) are read as the top.
**Why:** The Inbox was a second top: one more row, one more level, and rules of its own (nothing above it, not to be renamed or moved) for what the top of the outline already does. New work coming first is enough to find it and to file it.
**Tradeoff:** What is new sits among what is arranged at the top until it is filed, with nothing to tell the two apart but its place.

### 11. No todos

**Decision:** A workspace has no todos, and no Plan window. The outline holds folders and workspaces only; agents have no tools for it, and are told nothing about it. Events from when there were todos are still read: `item.completed` and `item.reopened` change nothing, and items without a workspace under a workspace's item (`underWorkspace`) are left out of what is shown, a workspace filed under one showing right under its supervisor. `start_agent` no longer takes `item` or `under`. Starting a workspace on an item written down earlier (Alt-Enter, its menu) is gone with them: it was how a todo became work, and a folder is not work to be started. A workspace started that way has its item's ID, and events from then are read as before (`attach`).
**Why:** Decided on 2026-11-28, to make room for something else in its place. The checklist had not proven itself: agents kept it only when asked (in tests on 2026-11-27, neither instructions nor a note with the first message made them write a plan unasked), and it cost a window, five tools and a paragraph of instructions with every turn. Folders, and moving workspaces among them, stay as they are.
**Tradeoff:** Nothing to steer an agent with but a message, and a lead can no longer hand a written step to a child or group its children under a heading. What was written as todos stays in the event log, unseen.

### 12. Unfiled workspaces by repository

**Decision:** The workspaces in no folder are grouped by repository above the folders, in the one sidebar there is. For a while there was a separate grouped view, behind a toggle, that hid the folders and could not be edited. It is gone.
**Why:** Some people find their work by repository. What is unfiled is where that matters most, while folders are the person's own order. Two views that work differently were one too many. Keeping trees whole keeps FDR-016's rule that a tree is one piece of work.
**Tradeoff:** Unfiled workspaces show in an order of repositories, not one the person chose. A child in another repository is listed under its parent's repository.

### 13. Folders of a repository

**Decision:** A folder at the top can belong to a repository (`repoId` on `item.created` and `item.moved`). It then shows in that repository's group. Dragging it changes which repository it belongs to, or makes it one across repositories. Only a top folder has a repository.
**Why:** Work that belongs to one repository can be grouped where that repository's work already is, while folders across repositories stay below. Dragging is how everything else in the outline is arranged, so it is also how a folder changes repository.
**Tradeoff:** A repository's heading shows only while something is in its group, so a new folder is written in a repository that already has unfiled work. Otherwise it is made below and dragged up.

## Related

- **ADRs:** ADR-001, ADR-004, ADR-016
- **FDRs:** FDR-001, FDR-002, FDR-012, FDR-016, FDR-018

## Open Questions

- A full-width page for the whole outline, perhaps as the home page instead of New workspace.
- A quick filter for the outline and a shortcut for a new item were canceled when [the sidebar outliner was removed](https://github.com/chattocorp/geordi/pull/618).
