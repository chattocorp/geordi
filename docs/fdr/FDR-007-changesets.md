# FDR-007: Changesets: what a workspace means for the next releases

**Status:** Active
**Last reviewed:** 2026-12-25

## Overview

Many repositories keep notes on their changes with a release tool, which later turns them into version bumps and changelogs. In such a repository, a workspace shows the change notes it adds or edits and what versions they lead to, so that one sees before merging what a piece of work means for the next release.

## Behavior

- In a repository that uses a release tool Geordi knows, a workspace has a **Changeset** tab next to **Changes**, above its terminals. Like every window but the conversation, both can be dragged to any of the workspace's three areas. Changes is in front to begin with.
- The sidebar does not show versions: a repository may release several packages, and a version on every row was more noise than news. The Changeset tab is where they are read.
- The Changeset tab's badge counts the change notes the workspace adds or edits. A Changesets note that names several packages counts once.
- In Team Chat, the notes are a **Release notes** section on the Work card and in Outline (FDR-029). Outline shows it with the pull request the checkout is linked to, or with the worktree if there is none.
- The tab is about what the workspace does to the notes, and nothing else: how many it adds or edits, and for each package with such notes, its name, its version now and after the next release, how big that step is, and those notes with their kind and text. A breaking change is marked. Select the filename to open its diff. Use the pencil to edit the note’s Markdown in place. Save writes the text to the worktree and preserves the note metadata. Cancel discards the draft. If another edit changes the body, saving reports the conflict and keeps the draft.
- An edited note shows its text once, with the words that were removed and added marked in place. If little of the earlier text is left, it shows the earlier text whole, then the new one. A note whose type or breaking flag changed shows both, the earlier one first; any other edited note says “edited”.
- The section's summary says how many notes are new and how many are edited. It names the next version only if a note is new, or its type or breaking flag changed: rewording a note causes no release. It says “breaking” only if this work makes a note breaking.
- Where notes were pending for such a package already, a line says how many: the next version counts them too.
- It follows the files: a note the agent writes, or one that comes in from the main branch, shows at once.
- The first time in a repository, the tab asks: it shows the command it would run to ask the tool, and runs it only once that was allowed. That holds for the repository from then on.
- If the tool can't be asked (it is not installed where the daemon runs, say), the tab says so. What the tool finds wrong with a package or a note is shown with that package.
- Geordi supports Sweet Release and Changesets. The daemon includes the Changesets plan reader. Sweet Release uses the installed `sweet` command.
- When you select **Merge PR**, Geordi compares the current target with the proposed merge. A first minor or major release, or an increase from patch to minor or major, or minor to major, needs confirmation only if it changes the planned version. If both plans produce the same next beta, the merge proceeds. The dialog lists every affected package with both versions. The release tool determines the level, including for packages below 1.0 and dependent packages.
- If the plan is unavailable, you can retry, cancel, or explicitly merge without the check. Repositories without a supported release tool keep their one-click merge.
- **Enable auto-merge** checks the release impact at enablement. If the plan is unavailable, you can retry or cancel. The target can change before the upstream forge merges the PR.

## Design Decisions

### 1. The tool says what is pending

**Decision:** The daemon asks the release tool itself (Sweet Release: `sweet status --json`, which it offers for automation) rather than read the notes and work out versions on its own.
**Why:** Which bump a note causes is the tool's business, and has rules of its own (per-repository change types, breaking changes before 1.0, prereleases). A second implementation would be wrong in the details, and stay wrong as the tool moves on.
**Tradeoff:** The reader must understand the repository’s configuration. The workspace shows any error from the tool.

### 2. The tool runs like our own git does

**Decision:** The tool runs in the worktree with the environment in which we run git there: whatever git it runs looks at the repository's own Git metadata, never the worktree's.
**Why:** The worktree, with its Git metadata, is the agent's to write; a tool that runs git in it the ordinary way would run whatever that metadata says to (ADR-003, `gitIn`).
**And only with the person's word:** the tool runs as the person, in a directory that is the agent's to write, because of files the agent can write. Like the repository's run commands (FDR-006), its command runs only once a person has agreed to it for the repository, which the daemon keeps where no agent can write.
**Tradeoff:** A tool that takes more from the worktree than files and git (code to run, say) could not be run this way, and would need an adapter that reads its files instead.

### 3. One adapter per tool

**Decision:** Everything about a tool is in one adapter in the daemon (`releases.ts`): whether a repository uses it, and how its pending notes are read. The rest of Geordi knows packages, versions and notes, not tools.
**Why:** Release tools differ in where they keep notes and how they are asked, and agree on what they are about. Another tool is another adapter, with nothing to change in the forge or the UI.
**Tradeoff:** What a tool has beyond packages, versions and notes (linked packages, release channels) has no place to show yet.

### 4. Compare committed release plans at merge time

The Changeset tab follows edits in the worktree. A merge uses only published changes, so its confirmation compares the target commit with the proposed merge result. A tool that can read a commit reads both trees straight from the repository's objects (`sweet status --json --rev`, Sweet Release 0.5.0 and later); one that only reads files on disk (Changesets) gets a private checkout of each, with no Git filters (LFS) applied. Geordi repeats the comparison when you confirm. This costs an extra read at merge time and keeps unpublished notes out of the decision.

### 5. An edited note counts as this work, with what it said before

**Decision:** Each note says what the workspace does to it: nothing, adds it, or edits it. An edited note carries its earlier type, breaking flag and text.
**Why:** A pull request that only rewords a pending note changes what the next release says. Leaving it out made such work look as if it had no notes.

- The earlier version comes from the commit the Changes list compares with (the merge base), by the name the file had there. A note that changed only on the main branch is not this work.
- The adapter parses the earlier file. The release tool runs once, for the current plan. Only notes the workspace touched are looked up.
- What the note says counts, not how its file is written. A note with the same type, breaking flag and text is untouched, whatever happened to its metadata's formatting, line endings, file mode or its name within the package's notes.
- A file moved in from elsewhere is an added note, whatever it says: from another package's notes (Sweet Release keeps them in each package's directory), or from outside the tool's notes.
- A Changesets note has a type for each package. It is edited for a package whose type or text changed, and added for a package it did not name before.
- If the earlier version can't be read, the note still shows as edited, with no difference to show. The plan does not fail.
- Deleted notes are left out. A release pull request deletes all of them, and listing those would be noise.
- Edited notes can be edited in place like added ones, with the same checks on the path and on links.

- The marks are drawn in the note's Markdown source, since formatted text can't show half of a mark removed. A text shown whole is formatted.
- One unchanged word between two changes is marked with them. Alternating single words are hard to read.

**Tradeoff:** Work that only deletes a note shows nothing here. The Changes list does.

## Out of Scope

- Creating notes, or preparing releases, from Geordi: agents and people do that with the tool.
