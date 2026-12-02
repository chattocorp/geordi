# FDR-013: Repository home page

**Status:** Accepted
**Last reviewed:** 2026-12-02

## Summary

A repository has a home page that says what needs the person on its upstream forge, and lists its pull requests and issues. It is the starting point for more forge features.

## Behavior

- Select a repository's name in the sidebar to open its home page. Its sign (a chevron on hover) still folds its workspaces.
- The page has three tabs: Overview, Pull requests and Issues (`?tab=pulls`, `?tab=issues`). A link beside them opens the repository upstream.
- **Overview**, grouped by why, not by date:
  - **Needs you:** pull requests whose review is asked of you; your own that were sent back, fail their checks, conflict with their base, or are ready to merge; issues assigned to you. Each row says why. When there is nothing, one quiet line says so.
  - **Waiting on others** (folded): your pull requests whose checks are running or that wait for a review.
  - **Your drafts** (folded).
  - **New issues:** the five newest open ones not assigned to you.
  - Beside it, the repository's workspaces and a link to start one; inactive ones folded beneath, under Inactive.
- Without credentials for the forge, nothing is anyone's: the overview lists the open pull requests instead of what needs you.
- **Pull requests** and **Issues** list everything, the most recently updated first: Open, Yours (Assigned to you, for issues) or Closed, thirty at a time with Show more.
- Every row opens the item's page in Geordi (`/repos/[id]/pulls/[number]`, `/repos/[id]/issues/[number]`). A pull request that a workspace made has Open workspace beside it; an open issue has Start workspace, which opens the composer with the repository chosen and the issue filled in.
- **An issue's or pull request's page** puts what it says first, across the whole width: its description, then its conversation (comments, and reviews that decide or say something), oldest first. Above them, one line says how it stands (open, draft, merged or closed), who opened it when, and for a pull request which branch it would merge into which; beneath that, a quiet line of only what there is to say: checks, review, conflicts, assignees, labels. The repository's name in the title bar leads back to it; links lead to it on the forge and to its workspace, or to start one. It reads; replying, reviewing and merging stay on the forge for now.
- What people write on a forge as HTML is shown as Markdown: a picture as a link to it (Geordi loads nothing from the web to show it), a link as a link; comments and layout tags go.
- What could not be read (no forge, no `origin`, rate limits) is said in one quiet line with Try again; what was known before stays on screen.

## Design decisions

1. **Ask, don't sync.** What needs someone is a few targeted questions to the forge (the open pull requests in one listing, the viewer's own read in full for their reviews and conflicts, the issues assigned to them), not a copy of every issue. Syncing would add history search and cross-repository views; none are needed here.
2. **The overview is a live view** (`repository`, ADR-009), kept in the forge's memory and never stored. Every repository is looked at in the background (when a daemon connects, then every five minutes), so its page has an answer before anyone opens it. The last answer is shown at once, looked at again when someone opens the page and it is older than 30 seconds, and every minute while anyone has it open. Until something is known, a `Loading` placeholder holds its place.
3. **The lists are paged queries**, asked once per page. The first page of the open pull requests and issues is read with the overview and kept for ten minutes: shown at once, and read again for next time when older than 30 seconds. A forge's paging cursor never reaches the browser: the forge hands out tokens of its own.
4. **Threads are read when opened**, and those the overview shows are read ahead with it, so that they open at once: kept ten minutes, read again for next time when older than 30 seconds. At most a hundred comments and reviews are read; the rest is on the forge.
5. **The forge asks upstream** (ADR-018); the daemon only says where `origin` points.
6. **Group by why.** A list of the newest items says little; a reason per row says what to do next.
7. **No README.** A repository's README describes it to strangers; on its home page here it only distracted from what needs doing.

## History

- 2026-11-19: tabbed lists of pull requests and issues, with paging and workspace actions.
- 2026-11-20: withdrawn; repository names only folded their workspaces.
- 2026-12-02: reinstated as the repository home page: what needs you, the lists, workspaces, and each issue and pull request on a page of its own.

## Related

- **ADRs:** ADR-006, ADR-009, ADR-018
- **FDRs:** FDR-001
