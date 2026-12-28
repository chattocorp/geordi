# Geordi

A self-hostable code forge and agent orchestrator. Geordi is in early development.

## Features

- 🌳 **Workspaces.** Each workspace starts on its own branch in a separate Git worktree.
  Run several workspaces in parallel without switching branches in your checkout.
- 🤖 **Claude Code, Codex, and OpenCode.** Choose a model, reasoning effort and permission mode.
- 💬 **Team Chat.** Work with a lead agent, invite teammates and follow their conversations.
  Send feedback while an agent works or queue a message for its next turn.
- 🧑‍🤝‍🧑 **Delegate through MCP.** Ask the lead to split work across the team or start a
  workspace in another repository. Geordi provides these tools through the Model Context Protocol (MCP).
- 👀 **Live changes.** Diffs update as the agent writes.
- 🖥️ **Terminals built in.** Open shells right next to the conversation.
- 🚦 **Pull requests at a glance.** Find workspaces that need attention in the sidebar.
  Review changes, fix failing checks and merge pull requests from **Outline**.
- ▶️ **Run your project.** Start repository tasks with dedicated ports for each worktree.
- 📦 **Release notes in view.** See the change notes a workspace adds and the versions
  they lead to.
- 🔁 **Survives restarts.** Agents keep working when you quit the app.
- 🏠 **Yours.** Runs on your machine, with your data in a local SQLite file.

## Design choices

- **A calm workspace.** The conversation and diffs take priority. A small set of colors
  makes actions and status easy to recognize. Idle workspaces stay still. A moving
  indicator tells you an agent is working or a check is running.
- **Planning happens in the conversation.** Ask the agent for a plan and tell it to wait
  for feedback before editing. Geordi can show its checklist as it works. There is no
  separate plan mode.
- **Three permission modes.** Choose Auto Mode, Full Permissions (Sandboxed) or Full
  Permissions. Geordi does not offer a mode that asks you to approve individual tool
  calls. See [Safety](#safety).
- **Use your own browser.** Project previews and external links open in your browser.
  There is no in-app browser.

## Install

Download the desktop app for macOS (Apple silicon), Windows or Linux (x64) from the
[latest release](https://github.com/chattocorp/geordi/releases/latest). On macOS, open the
disk image and drag Geordi to Applications. On Windows, extract the ZIP and open Geordi. On
Debian or Ubuntu, install the `.deb` (`sudo apt install ./Geordi-….deb`) and run `geordi`.
For a portable Linux download, make the AppImage executable (`chmod +x Geordi-*.AppImage`)
and run it, or extract the tarball and run `geordi` in it.
The app runs everything Geordi needs and keeps its data in `~/.geordi`.

On macOS, open **Settings → About** to check for updates, choose the Stable, Beta, or Alpha channel,
and restart to install a downloaded update. Geordi also checks on startup and hourly.

Geordi runs the agent CLIs you already use: sign in to
[Claude Code](https://docs.anthropic.com/en/docs/claude-code),
[Codex](https://github.com/openai/codex), or [OpenCode](https://opencode.ai) first.
For OpenCode, run `opencode auth login`, then open the workspace model picker.
Select **OpenCode** to use your configured model, or search the models reported by `opencode models`. For models with reasoning variants, the **Reasoning effort** menu lists the available levels. Leave it on **Default effort** to use OpenCode’s setting. Once OpenCode opens the session, the workspace shows the model and reasoning level it reports for your defaults. You can also enter a `provider/model` ID.
Messages sent during an OpenCode turn wait in the workspace queue. For GitHub, Geordi uses the GitHub CLI's
login.

To run Geordi without the desktop app (Node.js 24 or newer), run `npx geordi` and open
http://localhost:7717. See [Self-hosting](docs/self-hosting.md).

## Getting started

1. In **New workspace**, select **Add repository…** and choose a local Git repository.
   Use **Start from** to choose the base branch.
2. Choose a model or a team lead configured by the repository. Write your first message
   and select **Start workspace**. To explore the worktree before starting the agent,
   leave the message blank and select **Create workspace**.
3. Continue the conversation with your lead agent in **Team Chat**. Open **Outline → Team** to
   see who is working. Select a teammate to follow their conversation. Each agent
   session runs in a specific worktree. Teammates can share a worktree or use their own.
4. In **Outline → Todo**, track what remains to be done. To run a configured command
   or open a preview, expand the worktree under **Work** and open **Tasks**.
5. Under **Work**, select **Review** to open the diff or expand **Changes** to pick a file.
   Mark files **Viewed** as you go and send feedback through **Team Chat**.
6. For a repository with pull request support, select **Create PR** on the worktree
   when it’s available. Follow checks on the pull request in **Outline** and select
   **Merge PR** when you’re ready.

## Safety

> **Geordi has no authentication yet.** Anyone who can reach it can run agents on your
> machine, so it only listens on 127.0.0.1 and only answers to localhost hostnames.

Agents need to commit, push and use tools like `gh`, so by default they run without
permission prompts. On macOS, and on Linux with bubblewrap installed, the default is
**Full Permissions (Sandboxed)**: agents can do whatever your user can, except reach
mounted drives and private folders such as Documents and Downloads. Elsewhere the default
is **Full Permissions**, with no sandbox. Choose Full Permissions where an agent needs
those places.
Choose **Auto Mode** in the composer to restrict them: Claude then decides permissions
automatically, and Codex runs in its sandbox with automatic review. For OpenCode, choose
**Configured permissions** to use its permission rules and decline requests that require approval.

## Configuring a repository

A `.geordi.yml` at the top of a repository says what to run and where to look at it.
Expand the worktree under **Outline → Work** to find **Tasks**. Select **Play** on the
worktree to run the default tasks.

```yaml
tasks:
  web:
    command: pnpm dev --port $PORT
    ports: [http]
    url: http://localhost:{http}/
    default: true
```

See [Configuration](docs/configuration.md) for everything it can say.

## Learn more

- [Configuration](docs/configuration.md): the `.geordi.yml` reference
- [Connect an external agent](docs/self-hosting.md#connect-an-external-agent) with Codex CLI, Claude Code, or another HTTP MCP client.
- [Self-hosting](docs/self-hosting.md): running forge and daemon yourself, and their
  settings
- [Contributing](CONTRIBUTING.md): developing Geordi
- [Architecture decisions](docs/adr/INDEX.md) and [feature decisions](docs/fdr/INDEX.md)
- [Backlog on GitHub Issues](https://github.com/chattocorp/geordi/issues)

## License

Copyright 2026 ChattoCorp GmbH. Geordi is licensed under the [Apache License, Version 2.0](LICENSE).
