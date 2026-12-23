# FDR-005: Settings

**Status:** Active
**Last reviewed:** 2026-12-22

## Overview

One place for what is set up once and then left alone: how Geordi looks, and which repositories it knows. It keeps such things out of the sidebar, which is for the work at hand.

## Behavior

- Settings are a page of their own, in the main content area beside the sidebar, at `/settings/<section>`. Cmd+, (Ctrl+, elsewhere than on a Mac) opens it, as does "Settings" at the foot of the sidebar (marked while one is there) and, in the desktop app, "Settings…" in the app menu. One leaves it as any other page.
- It has sections, listed on its left, each at an address of its own, and opens where it was left. The sections are General, Notifications, Keyboard, Repositories, Providers, Agent access and About.
- **General** lets you choose a color mode (System, Light, or Dark) and a palette (Geordi, Graphite, Slate, Parchment, Forest, or Plum). Each palette has a miniature workspace preview in the current mode. Selection applies immediately. System follows the computer’s appearance and keeps the chosen palette. Geordi is the default palette. These choices apply across workspaces in this browser.
- **General** also offers **Keep the computer awake**, off by default. See decision 6.
- **Keyboard** lists the keyboard shortcuts, by group, as they are pressed on this platform. They are all defined in one place (`@geordi/ui/keys`), which is what the page lists: a new shortcut shows there by being added.
- **Notifications** turns telling of finished agents on or off (FDR-008), and sends a test: a notification and the sound, as when an agent is done, with a word on what came of it and where to look if nothing showed.
- **Repositories** lists the repositories Geordi knows, with their paths and how many workspaces are in use in each. **Add repository…** opens a folder chooser on desktop. In a browser, enter a Git checkout’s path on the Geordi host. Geordi explains invalid paths and lets you try again.
- Each repository is a row like a provider's: its picture, its name, and below it one line saying whether the daemon can read it on its upstream forge, independently of any workspace (the host and whether it signed in or read anonymously, or what is wrong). Unfolded, the row shows its directory, its origin (without credentials), the kind of forge and how the daemon signs in, and any problem with a link to the setup guide, beside **Check again** and **Remove**. The daemon checks each time the page is shown, through the same forge registry workspaces use; nothing shown carries credentials or the forge's own error text. An origin on no forge (a local path) says so, without alarm.
- Settings warns when a registered checkout is missing. Expand the row and choose **Remove**. Confirm once to stop the repository’s agents and jobs, delete its Geordi worktrees (including uncommitted edits), and archive its conversations. Existing checkouts and Git branches stay on disk.
- **Providers** shows which agent programs the daemon found and how many turns each is running. When the daemon disconnects, availability is unknown. New workspaces can use any available provider.
- In **Executable paths**, enter absolute paths to the Codex, Claude Code or OpenCode programs or wrapper scripts on the daemon’s machine. Geordi checks changed paths when you save, without running a program to validate it. A blank field uses the provider’s environment variable or finds the program on `PATH`. Saved paths apply the next time a session starts, and the providers and model picker refresh without a daemon restart.
- **Identify Geordi to Claude Code** is a choice for the installation. It is experimental and off by default. See decision 5.
- **Agent access** issues and revokes named MCP tokens, each for the repositories chosen with checkboxes (All and None only change the choice; repositories added later are never included). Settings shows a new token once, with the URL to use in the client (FDR-002).
- **Release notes** lists published versions, newest first. When you build Geordi from source, pending app notes appear above them under **Unreleased**.
- **About** describes Geordi and shows the running release version.
- The workspace picker and the first-run screen offer the same **Add repository…** action as Settings. Adding a checkout opens the workspace composer with that repository selected, including when Geordi already knows it. The composer keeps your draft and attachments.
- Select a repository name or icon in the sidebar to fold or expand its workspaces. A folded group shows its workspace count. The browser remembers which groups are folded.

## Design Decisions

### 1. A page, not a dialog

**Decision:** Settings are a page of their own, in the main content area, with the sidebar beside them. (They were a dialog at first.)
**Why:** A dialog felt cramped and stood apart from the rest of Geordi. A page has room, an address for each section, and is left the way every other page is: back, or anything in the sidebar.
**Tradeoff:** Opening them leaves the page one was on; back returns to it.

### 2. Two kinds of setting, kept where each belongs

**Decision:** What is a preference of the person at this browser (the theme and palette) lives in the browser's storage. What belongs to the installation (its repositories) is events, like all other state (ADR-001).
**Why:** A theme shouldn't follow you to another screen, and a repository shouldn't exist in one browser only.
**Tradeoff:** The page doesn't say which is which.

### 3. Remove a repository in one operation

The confirmation covers all worktrees in the repository, including folders left behind when a checkout disappears. Geordi checks workspace locks first (FDR-015). It removes the registration after cleanup succeeds so the person can retry an interrupted removal.

### 4. Update preferences belong to the installed app

Signed macOS releases check for stable updates at startup and hourly. **Settings → About** shows update status and lets the person check for updates or choose Stable, Beta, or Alpha. Alpha also receives eligible beta and stable releases. Its setting persists across releases. Choosing Stable keeps
the installed version until a newer stable release is available. Builds installed from source
stay on the developer's chosen revision.

After downloading an update, About shows its version and a **Restart to update** button. People choose the time because restarting ends terminal sessions
and jobs. Detached agent turns continue.

### 5. Telling Claude Code that Geordi started it

**Decision:** An installation setting (the `preferences.changed` event), off by default. On, the forge marks each Claude turn it sends (`identify` on `agent.message`), and the host starts the ACP wrapper with `CLAUDE_CODE_ENTRYPOINT=geordi` (`apps/daemon/src/agents/entrypoint.ts`). Off, the variable is removed, so the Agent SDK puts in its own `sdk-ts`. A value inherited from the daemon's environment (`cli` from a Claude Code terminal, say) is never passed on. Our own name is the only one we set; never one of Anthropic's clients (`cli`, `claude-vscode`, `claude-desktop`). It takes effect when an agent's CLI next starts (a new or resumed session, or after five idle minutes); a running one keeps its label. Claude Code records the label as `entrypoint` in each transcript line.
**Why:** The wrapper runs Claude Code through the TypeScript Agent SDK, which labels it `sdk-ts`. People measured `sdk-*` sessions filling the 5-hour limit about 1.8–2.9× as fast as interactive ones for the same tokens, and a custom label at about the interactive rate ([anthropics/claude-code#97074](https://github.com/anthropics/claude-code/issues/97074)). A setting, not an environment variable, because nobody should have to edit the app's environment.
**Tradeoff:** The variable is undocumented and Anthropic has not said whether third parties should set it, so this is no promised saving and may stop mattering or change. A custom label also changes some of Claude Code's own behaviour (Paseo found the `claude-code-guide` agent added, background memory consolidation allowed, and the sessions listed in `claude --resume`). That is why it is off by default, a rare option where Geordi otherwise decides.

### 6. Keeping the computer awake while agents work

**Decision:** An installation setting (`preferences.changed`), off by default. The forge tells the daemon, which holds off sleep while an agent is at work or about to start (`apps/daemon/src/awake.ts`). An agent waiting for the person's answer does not count, nor does what an idle agent left running in the background. Each system's own means is held by a helper process that ends with the daemon: `caffeinate` on macOS, `systemd-inhibit` on Linux, `SetThreadExecutionState` through PowerShell on Windows.
**Why:** A computer left alone goes to sleep in the middle of long turns. The daemon runs the agents, so it knows when they work even while the forge restarts, and it works the same for the desktop app and `npx geordi`. Off by default, because it uses battery.
**Tradeoff:** The display still turns off, and closing the lid can still put the computer to sleep. Agents that go on after Geordi quits no longer keep it awake. On Linux, the lock covers `sleep` as well as `idle`, because GNOME's own idle suspend does not look at logind's `idle` locks. So suspending by hand can be refused while agents work. Where the system refuses the lock (no systemd, or a session over SSH), the daemon says so in its log and leaves it.
