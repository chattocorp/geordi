# Contributing

## Setup

Requires [mise](https://mise.jdx.dev/).

```sh
mise install
pnpm install
pnpm --filter @geordi/web exec playwright install chromium   # once, for the tests
pnpm dev
```

`pnpm dev` starts the forge on http://localhost:5173 and a daemon that connects to it,
with data in `./.data`.

| Command                               | Purpose                   |
| ------------------------------------- | ------------------------- |
| `pnpm dev`                            | Start all apps            |
| `pnpm check`                          | Type-check all packages   |
| `pnpm lint`                           | Check formatting and lint |
| `pnpm format`                         | Format all files          |
| `pnpm test`                           | Run all tests             |
| `pnpm --filter @geordi/web storybook` | Browse the design system  |

The tests render the UI's stories in a real browser.

Before you open a pull request: `pnpm check && pnpm lint && pnpm test && sweet doctor`.

## Measuring forge startup

Run `pnpm benchmark:startup` from the repository root. It builds the forge and creates a temporary
SQLite database under `.context`. Allow about 2 GB of free space. It uses synthetic conversations
and starts no daemon or agents.

The benchmark keeps 174 sessions unarchived, including three running turns, while growing the
log from about 50,000 to 650,000 events. Each sample starts a new Node process. At each size it
runs one full replay to create a checkpoint, then reports medians from five checkpoint restores.
The last five samples include 5,000 events appended after the checkpoint.

- **Nav** measures time from process startup to the first sidebar response over WebSocket.
- **RSS** and **Heap** measure resident memory and live JavaScript heap after forced garbage
  collection. **Peak** includes the first checkpoint write on full replay. **Ckpt** is the
  compressed checkpoint size. All sizes use decimal MB.
- **Open** measures the first workspace response, including transcript reconstruction when needed,
  serialization, transfer and parsing. The final case opens a conversation updated since the checkpoint.

The command checks the replay counts, sidebar and transcript. It replaces
`.context/startup-benchmark.json` with the raw samples (times in ms and sizes in bytes).
Save a copy before comparing revisions on the same machine and Node version. Run on an idle
machine. Timings vary with load and filesystem caching, so they have no fixed pass threshold.

## Working on Geordi in Geordi

In a Geordi workspace, expand the worktree under **Outline → Work** and open **Tasks**.
Use these tasks instead of `pnpm dev`, which uses fixed ports. The setup script installs dependencies when the worktree is made.

- **Geordi** starts an isolated copy: the **Web server** and **Agent daemon** tasks,
  on the workspace's ports. Its data (worktrees, agent turns, approvals, ports) stays in
  the worktree's `.data/`, apart from the installed app's `~/.geordi`. It starts with two sample repositories.
- **Storybook** shows the components.
- **Tests** runs `pnpm test` in the workspace. On macOS, use this task when the
  agent runs in a sandbox. The daemon tests need `ps` and must start their own sandbox.
- The web server reloads frontend changes; the daemon restarts when its source changes.
  Use **Tasks** to stop and start services, for example to test reconnecting.
- Stop test agents before you discard a test copy: agent turns can outlive their daemon,
  as they do in the installed app.

## The desktop app

- **Desktop → Electron dev app** (or `pnpm desktop:dev`) builds and launches a separate
  **Geordi Dev**, with its data, logs and build in `.data/desktop/`, on the workspace's
  ports. It is a production build without hot reload: start the task again after a change.
- `pnpm desktop:package` builds the app into `apps/desktop/dist/` without touching the
  installed one.
- On macOS, `pnpm desktop:dmg` builds a drag-to-install disk image for your Mac in
  `apps/desktop/dist/`.
- On macOS, run `pnpm desktop:install` from the repository root to build the full app,
  replace `/Applications/Geordi.app`, and open it. Restarting Geordi ends its terminals
  and tasks. The installer writes to `apps/desktop/dist/install.log`.

## Release notes

Every change people will notice needs a release note, committed with the change. Write it
for the people who use Geordi:

```sh
printf 'Describe the change.\n' | sweet change . --type feature --stdin
```

Types are in `.sweet.config.yml`. See
[Sweet Release](https://github.com/chattocorp/sweet-release).

## Decisions and backlog

- [`docs/adr/`](docs/adr/INDEX.md): architecture decision records
- [`docs/fdr/`](docs/fdr/INDEX.md): feature decision records
- [GitHub Issues](https://github.com/chattocorp/geordi/issues) for bugs, features, and tasks
- [`apps/daemon/README.md`](apps/daemon/README.md): live checks of agent sessions
