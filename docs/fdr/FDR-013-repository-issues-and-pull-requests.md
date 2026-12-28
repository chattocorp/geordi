# FDR-013: Repository home page

**Status:** Accepted
**Last reviewed:** 2026-12-28

## Summary

A repository has a home page that says what needs the person on its upstream forge, and lists its pull requests and issues. It is the starting point for more forge features.

## Behavior

- Select a repository's name in the sidebar to open its home page. Its sign (a chevron on hover) still folds its workspaces.
- Repository pages, issues, pull requests and milestones show their title at the top of the content pane. On wider screens, the app bar also shows the title.
- The page has three tabs: Overview, Pull requests and Issues (`?tab=pulls`, `?tab=issues`). A link beside them opens the repository upstream.
- **Overview**, grouped by why, not by date:
  - **Needs you:** pull requests whose review is asked of you; your own that were sent back, fail their checks, conflict with their base, or are ready to merge; issues assigned to you. Each row says why. When there is nothing, one quiet line says so.
  - **Waiting on others** (folded): your pull requests whose checks are running or that wait for a review.
  - **Your drafts** (folded).
  - **New issues:** the five newest open ones not assigned to you.
  - Beside it, the repository's workspaces and a link to start one; with snoozed workspaces folded under **Snoozed**.
- Without credentials for the forge, nothing is anyone's: the overview lists the open pull requests instead of what needs you.
- **Pull requests** and **Issues** list everything, the most recently updated first: Open, Yours (Assigned to you, for issues) or Closed. A search box above narrows them: what is open (or yours) is read whole and filtered as you type, fuzzily, by title (or number and author), with what matched marked; what is closed is searched by the forge once typing pauses (its own word search, which reads descriptions too), thirty at a time with Show more.
- The **Pull requests** and **Issues** tabs refresh every minute while open. Use **Refresh from the forge** to fetch immediately. Refresh keeps the filter, search, and number of pages you opened. If a refresh fails, the last result stays visible.
- Every row opens the item's page in Geordi (`/repos/[id]/pulls/[number]`, `/repos/[id]/issues/[number]`). A pull request that a workspace made, and an issue that workspaces are linked to (FDR-031), has Open workspace beside it (a menu, where there are several); an open issue without one has Start workspace, which opens the composer with the repository chosen and the issue filled in.
- **An issue's or pull request's page** puts what it says first: its description, then its conversation (comments, and reviews that decide or say something), oldest first, at least as wide as a page of text. One line above says how it stands (open, draft, merged or closed), who opened it when, which branch a pull request would merge into which, and when and why an issue was closed. Beside them on a wide screen, below them on a narrow one, are boxes of what the forge knows, each only where there is something to say: **Merge** (ready, or what keeps it: a draft, conflicts, branch rules, a review, failing or running checks, being behind; merged by whom and when; auto-merge), **Checks** (each by name, failures first), **Other checks** (GitHub runs on the same commit outside the pull request’s status), **Reviewers** and what each said, **Changes** (lines added and removed, files, commits), what it **closes** or the **pull requests** that close it, **Assignees**, **Labels** (and an issue's type), **Milestone** and **Participants**. The repository's name in the title bar leads back to it; links lead to it on the forge and to its workspace, or to start one. It reads; replying, reviewing and merging stay on the forge for now.
- **Milestones**, a tab where the repository has any: the open ones, the soonest due first, each with when it is due (in the danger colour once overdue), the first line of its description, and how far it is (a bar, and how many of how many are done, where the forge counts them); the closed ones folded beneath. Each opens on a page of its own (`/repos/[id]/milestones/[milestone]`): its description and progress, then all its issues and pull requests, open or closed, filtered as you type. The Milestone box on an issue or pull request leads there.
- What people write on a forge as HTML is shown as Markdown: a picture as a link to it (Geordi loads nothing from the web to show it), a link as a link; comments and layout tags go.
- What could not be read (no forge, no `origin`, rate limits) is said in one quiet line with Try again; what was known before stays on screen.

## Design decisions

1. **Ask, don't sync.** What needs someone is a few targeted questions to the forge (the open pull requests in one listing, the viewer's own read in full for their reviews and conflicts, the issues assigned to them), not a copy of every issue. Syncing would add history search and cross-repository views; none are needed here.
2. **The overview is a live view** (`repository`, ADR-009), kept in the forge's memory and never stored. Every repository is looked at in the background (when a daemon connects, then every five minutes), so its page has an answer before anyone opens it. The last answer is shown at once, looked at again when someone opens the page and it is older than 30 seconds, and every minute while anyone has it open. Until something is known, a `Loading` placeholder holds its place.
3. **Issue and pull request lists are live views** (ADR-009). Open lists are read whole (at most a thousand items) for instant filtering. The overview reads them ahead so the tabs can open quickly. Closed lists are paged and searched upstream. Refresh rebuilds the visible pages from the first page so items that change position are shown in the correct order. Windows on the same list share the upstream reads.
4. **Threads are read when opened**, and those the overview shows are read ahead with it, so that they open at once: kept ten minutes, read again for next time when older than 30 seconds. At most a hundred comments and reviews are read; the rest is on the forge.
5. **The forge asks upstream** (ADR-018); the daemon only says where `origin` points.
6. **Group by why.** A list of the newest items says little; a reason per row says what to do next.
7. **Milestones are read whole.** A repository's milestones are read with the overview (which is how the tab knows to show itself) and kept like everything else; a milestone's issues and pull requests are read whole (at most a thousand), so that both its open and closed ones can be filtered at once: ahead, with the overview, for the ten open milestones due soonest (one after another), and otherwise when it is opened. A milestone is found by its id in the URL and listed by its title, which is how the forge filters.
8. **No README.** A repository's README describes it to strangers; on its home page here it only distracted from what needs doing.

## History

- 2026-11-19: tabbed lists of pull requests and issues, with paging and workspace actions.
- 2026-11-20: withdrawn; repository names only folded their workspaces.
- 2026-12-02: reinstated as the repository home page: what needs you, the lists, workspaces, and each issue and pull request on a page of its own.

## Related

- **ADRs:** ADR-006, ADR-009, ADR-018
- **FDRs:** FDR-001, FDR-031
