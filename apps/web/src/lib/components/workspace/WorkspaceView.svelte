<script module lang="ts">
	export type WorkspaceFrame = {
		side: number;
		changes: number;
		open: boolean;
		/** The sheet beside the conversation folded to its tab row, if one is. */
		fold?: 'side' | 'dock' | null;
	};
</script>

<script lang="ts">
	import TokenUsage from '#lib/components/TokenUsage.svelte';
	import { restoreDiff, type Area, type Arrangement } from './diff-tabs.ts';
	import { archiveAndNavigate, snoozeAndNavigate } from './afar.svelte.ts';
	import { goto, invalidateAll, pushState, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import {
		actionsFor,
		PUBLISHING,
		standingOf,
		type WorkspaceAction,
		type WorkspaceStanding
	} from '@geordi/ui/actions';
	import { hint, pressed } from '@geordi/ui/keys';
	import TaskHint from './TaskHint.svelte';
	import WorkspaceHeading from './WorkspaceHeading.svelte';
	import DiffViewedButton from './DiffViewedButton.svelte';
	import MessageView from './MessageView.svelte';
	import { subagentBlocks, type TurnChanges } from '#lib/transcript.ts';
	import type { SubagentItem, Workspace } from '#lib/server/workspaces.ts';
	import { agentName } from '#lib/format.ts';
	import ConversationTab from './ConversationTab.svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import {
		add,
		close,
		flatten,
		groupsOf,
		insert,
		move,
		open,
		prune,
		singleGroup,
		tabsOf,
		type Group,
		type Layout,
		type Zone
	} from '#lib/layout.ts';
	import {
		CONFIG_FILE,
		JOB_TERMINAL,
		SCRIPTS,
		dependentsOf,
		startOrder,
		type PortConflict,
		type PullRequest,
		type Script
	} from '@geordi/protocol';
	import JobMark, { type JobState } from '@geordi/ui/JobMark.svelte';
	import RunPane from '@geordi/ui/RunPane.svelte';
	import RunTools from '@geordi/ui/RunTools.svelte';
	import RunTab from '@geordi/ui/RunTab.svelte';
	import { setChangedFiles } from '#lib/changedFiles.ts';
	import { follow } from '#lib/live.svelte.ts';
	import { getRibbonPosition, getShowSnoozed } from '#lib/components/settings.svelte.ts';
	import { persisted } from '@geordi/ui/persisted';
	import type { Navigation, WorkspaceLive } from '#lib/server/views.ts';
	import { problemOf } from '#lib/problem.ts';
	import Badge from '@geordi/ui/Badge.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import PortConflictDialog from './PortConflictDialog.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import CommandPalette from '#lib/ui/CommandPalette.svelte';
	import { runShortcut } from '#lib/commands.ts';
	import { workspaceCommands } from './commands.ts';
	import Notice from '#lib/ui/Notice.svelte';
	import Panes from '#lib/ui/Panes.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import Split from '#lib/ui/Split.svelte';
	import TitleBar from '@geordi/ui/TitleBar.svelte';
	import {
		startTerminal,
		closeTerminal,
		continueWorkspace,
		approveRun,
		editReleaseNote,
		editScratchpad,
		findPaths,
		lockWorkspace,
		openFolder,
		revealFile,
		restoreWorktree,
		restoreWorkspace,
		runSetup,
		runTasks,
		say,
		setBase,
		stopTask,
		stopJob,
		updateWorkspace
	} from '../../../routes/workspaces.remote';
	import { addedNoteCount } from '#lib/release-notes.ts';
	import { pullActionPending, runPullAction, reviewProblems } from './review.svelte.ts';
	import { archive as archiveWorkspace, archiveProblems, beingArchived } from './archive.svelte.ts';
	import PullRequestTab from '@geordi/ui/PullRequestTab.svelte';
	import Markdown from '#lib/components/Markdown.svelte';
	import PullRequestPane from '@geordi/ui/PullRequestPane.svelte';
	import Changes from '@geordi/ui/Changes.svelte';
	import ChangesScope from './ChangesScope.svelte';
	import PullDiffFile from './PullDiffFile.svelte';
	import DiffComments from './DiffComments.svelte';
	import { getPullFiles } from '../../../routes/repos.remote';
	import CombinedDiffFile from './CombinedDiffFile.svelte';
	import { diffKey, diffsLoading, isViewed, setViewed } from '#lib/viewed.svelte.ts';
	import DiffSection from '@geordi/ui/DiffSection.svelte';
	import { getTurnFile } from '../../../routes/workspaces.remote';
	import PatchView from '../PatchView.svelte';

	import DiffStat from '@geordi/ui/DiffStat.svelte';
	import Changeset from './Changeset.svelte';
	import Scratchpad from './Scratchpad.svelte';
	import Conversation from './Conversation.svelte';
	import { foreground } from '#lib/foreground.svelte.ts';
	import FileView from './FileView.svelte';
	import ConversationPreview from '@geordi/ui/ConversationPreview.svelte';
	import MessageCopy from '@geordi/ui/MessageCopy.svelte';
	import { previewConversations, type ConversationSnapshot } from '@geordi/ui/pills';
	import SourceWindow from './SourceWindow.svelte';
	import DiffWindow from './DiffWindow.svelte';
	import { initWrapLines, type FileTools } from './window-tools.svelte.ts';
	import WindowTools from './WindowTools.svelte';
	import NewWorkspace from './NewWorkspace.svelte';
	import BranchPicker from './BranchPicker.svelte';
	import Terminal from './Terminal.svelte';
	import WorkspaceActions from '@geordi/ui/WorkspaceActions.svelte';

	type Props = {
		/** The workspace as it is now: it comes live, over the page's one connection. */
		workspace: WorkspaceLive;
		frame: { current: WorkspaceFrame };
	};
	let { workspace, frame }: Props = $props();
	// (never another's: the page makes a new view for each workspace)
	// svelte-ignore state_referenced_locally
	const id = workspace.id;

	// its repository, as everyone knows it; by its ID until that has come
	const everything = follow<Navigation>('navigation');
	const repo = $derived(
		everything.current?.repos.find((repo) => repo.id === workspace.repoId) ?? {
			id: workspace.repoId,
			name: workspace.repoId
		}
	);
	let columnWidth = $state<number>();
	const firstPrompt = $derived(workspace.transcript.find((item) => item.kind === 'user')?.text);
	const git = $derived(workspace.git);
	// Local Git can answer before the upstream lookup. Keep the last complete result
	// for the ribbon and its pull request tab while the next check is in flight.
	let lastChecked = $state.raw<WorkspaceLive['git']>(null);
	$effect.pre(() => {
		if (!git?.checking) lastChecked = git;
	});
	const checked = $derived(git?.checking ? lastChecked : git);
	// The workspace's pull request, with the branch it is from (FDR-024): one at most.
	const pulls = $derived.by((): (PullRequest & { branch: string })[] => {
		const upstream = checked?.upstream;
		return upstream?.pull && upstream.pull.state !== 'unknown'
			? [{ ...upstream.pull, branch: upstream.branch }]
			: [];
	});
	const pull = $derived(checked?.upstream?.pull);
	let pickedPull = $state<string | null>(null);
	const shownPull = $derived(pulls[0]);
	const reviewPull = $derived(pulls.find((pull) => pull.number === pickedPull));
	const pullReview = $derived(
		pickedPull
			? getPullFiles({
					id: workspace.repoId,
					number: pickedPull,
					revision: JSON.stringify([
						reviewPull?.state,
						reviewPull?.base,
						reviewPull?.baseSha,
						reviewPull?.headSha
					])
				})
			: undefined
	);
	const reviewResult = $derived(pullReview?.current);
	const reviewFiles = $derived(
		reviewResult && 'files' in reviewResult ? reviewResult.files : undefined
	);
	const reviewWarning = $derived(
		reviewResult && 'warning' in reviewResult ? reviewResult.warning : null
	);
	const displayedChanges = $derived(
		pickedPull
			? {
					changes: reviewFiles
						? { files: reviewFiles, comparisonTarget: reviewPull?.base ?? undefined }
						: null,
					unavailable:
						reviewResult && 'problem' in reviewResult
							? (reviewResult.problem ?? null)
							: (pullReview?.error?.message ?? null)
				}
			: git
	);
	let pullDiffPath = $state<string>();
	const pullDiffFile = $derived(reviewFiles?.find((file) => file.path === pullDiffPath));
	function pickPull(number: string | null) {
		if (number !== pickedPull) pullDiffPath = undefined;
		pickedPull = number;
	}
	const running = $derived(workspace.status === 'running');
	const offline = $derived(everything.current?.harnesses === null);
	// as the sidebar lists it: where it can be snoozed, and whether it is
	const listed = $derived(everything.current?.workspaces.find((item) => item.id === id));
	const showSnoozed = getShowSnoozed();
	const waiting = (conversation: { pendingDelivery?: boolean }) =>
		!!conversation.pendingDelivery && offline;

	// A workspace has a fixed frame of three areas: the main one, and beside it one above
	// the other (the side, and the dock). Windows are tabs named after what they show: the
	// conversation, the workspace's `changes`, its `changeset` and `scratchpad`, `diff` and
	// `terminal:<name>`. The conversation lives in the main area; everything else can be
	// dragged from any area to any other.
	const CHAT = 'chat';
	const PR = 'pr';
	const COMBINED = 'combined-diff';
	const PULL_DIFF = 'pull-diff';
	const TURN = 'turn-changes';
	let selectedTurn = $state.raw<TurnChanges & { workspaceId: string }>();
	const CHANGES = 'changes';
	/** The repository's links and jobs, and how they are: in the dock, where their output is. */
	const RUN = 'run';
	const CHANGESET = 'changeset';
	/** The workspace's notes, `.context/scratchpad.md`: the person's and the agent's (FDR-021). */
	const SCRATCHPAD = 'scratchpad';
	const SCRATCHPAD_ICON = 'icon-[lucide--notebook-pen]';
	/** A conversation that has not begun: there is one at most. */
	const DRAFT = 'draft';
	// Only opaque tab IDs go in the saved layout. A snapshot belongs to this view.
	const snapshots = new SvelteMap<string, ConversationSnapshot>();
	function showSnapshot(snapshot: ConversationSnapshot) {
		for (const [tab, existing] of snapshots) {
			if (existing.text === snapshot.text) return showTab(tab);
		}
		const tab = 'snapshot:' + crypto.randomUUID();
		snapshots.set(tab, snapshot);
		showTab(tab);
	}
	const sourceOf = (tab: string) => (tab.startsWith('source:') ? tab.slice(7) : undefined);
	const terminalOf = (tab: string) => (tab.startsWith('terminal:') ? tab.slice(9) : undefined);
	/** An agent working alongside this workspace's own (`agent:<its workspace's ID>`). */
	const aideOf = (tab: string) =>
		tab.startsWith('agent:') ? workspace.aides.find((aide) => aide.id === tab.slice(6)) : undefined;

	const reviewerTab = (owner: string, child: string) =>
		'subagent:' + JSON.stringify([owner, child]);
	const reviewers = $derived.by(() => {
		const found = new SvelteMap<
			string,
			{
				owner: WorkspaceLive['aides'][number];
				child: SubagentItem;
				parentTab: string;
				parentName: string;
			}
		>();
		function collect(
			owner: WorkspaceLive['aides'][number],
			items: Workspace['transcript'] | SubagentItem['items'],
			parentTab: string,
			parentName: string
		) {
			for (const child of items) {
				if (child.kind !== 'subagent') continue;
				const tab = reviewerTab(owner.id, child.id);
				found.set(tab, { owner, child, parentTab, parentName });
				collect(owner, child.items, tab, child.title || 'Subagent');
			}
		}
		for (const owner of [workspace, ...workspace.aides])
			collect(
				owner,
				owner.transcript,
				owner.id === id ? CHAT : `agent:${owner.id}`,
				agentName[owner.agent]
			);
		return found;
	});

	// How the windows are arranged, and the sizes of the frame, are remembered in this browser.
	// (`id` never changes: the page creates a new view per workspace.)
	const ribbonPosition = getRibbonPosition();
	const wrapLines = initWrapLines();
	/** The tools of the files each window shows, for its tab bar. */
	const windowTools = new SvelteMap<string, FileTools[]>();
	const toolsIn = (tab: string) => (tools: FileTools) => {
		windowTools.set(tab, [...(windowTools.get(tab) ?? []), tools]);
		return () => {
			const left = (windowTools.get(tab) ?? []).filter((other) => other !== tools);
			if (left.length) windowTools.set(tab, left);
			else windowTools.delete(tab);
		};
	};
	const arrangement = persisted<Arrangement>(`geordi:arrangement:${id}`, {});
	const saved = $derived(restoreDiff(arrangement.current));
	/** How the Changes tab shows its files: a preference of this browser, like the frame. */
	const changesView = persisted<'list' | 'tree'>('geordi:changes-view', 'list');
	/** What is folded shut in the Changes tab, remembered for each workspace. */
	const changesFolds = persisted(`geordi:changes-folds:${id}`, {
		sections: [] as string[],
		dirs: [] as string[]
	});
	const toggleSide = () => (frame.current = { ...frame.current, open: !frame.current.open });
	/** Folds one of the two sheets beside the conversation, or unfolds it: never both at once. */
	const toggleFold = (area: 'side' | 'dock') =>
		(frame.current = { ...frame.current, fold: frame.current.fold === area ? null : area });

	const terminalTitles = new SvelteMap<string, string>();
	/** Terminals asked for just now, whose shells are still starting. */
	const starting = new SvelteMap<string, Promise<unknown>>();
	$effect(() => {
		for (const name of starting.keys())
			if (workspace.terminals.includes(name)) starting.delete(name);
	});

	// Which windows there are follows from the workspace, not from memory: the conversation
	// and the changes always, the changeset where the repository has one, a terminal for
	// every running shell and for no other.
	const exists = (tab: string) => {
		const terminal = terminalOf(tab);
		if (terminal) return workspace.terminals.includes(terminal) || starting.has(terminal);
		if (snapshots.has(tab)) return true;
		if (tab === COMBINED) return true;
		if (tab === PULL_DIFF) return !!pickedPull && !!pullDiffPath;
		if (tab === TURN) return !!selectedTurn;
		if (tab === PR) return !!shownPull;
		if (tab === CHANGESET) return !!workspace.git?.release;
		if (tab === RUN) return runnable;
		if (tab === DRAFT) return drafting;
		if (tab.startsWith('subagent:')) return reviewers.has(tab);
		if (tab.startsWith('agent:')) return !!aideOf(tab);
		return (
			tab === CHAT ||
			tab === CHANGES ||
			// a file in the worktree, which an archived workspace has none of
			(tab === SCRATCHPAD && !workspace.archivedAt) ||
			(tab === 'diff' && !!saved.diffPath) ||
			!!sourceOf(tab)
		);
	};
	/** The three areas' windows: as they were arranged, and what is new where it belongs. */
	const layouts = $derived.by((): Record<Area, Layout> => {
		const placed: string[] = [];
		// a window is in one place only: where it was put first, going through the areas
		const arranged = (area: Area) => {
			const layout = prune(
				saved[area] ?? singleGroup([], { id: area }),
				(tab) =>
					!placed.includes(tab) &&
					(exists(tab) ||
						(tab === CHANGESET && (!workspace.git || workspace.git.releasePending)) ||
						(tab === RUN && configPending))
			);
			placed.push(...tabsOf(layout));
			return layout;
		};
		// only the main area is split into more: beside it, each area is one row of tabs
		let [main, side, dock]: Layout[] = [
			arranged('main'),
			flatten(arranged('side'), 'side'),
			flatten(arranged('dock'), 'dock')
		];
		// What nobody has placed yet goes where it belongs, without pushing to the front:
		// the conversation in the main area, what the workspace has done beside it, terminals
		// (opened in another browser, say) in the dock.
		if (!placed.includes(CHAT)) main = add(main, CHAT);
		// the agents working alongside: conversations too, next to the workspace's own
		const beside = groupsOf(main).find((group) => group.tabs.includes(CHAT))?.id;
		for (const aide of workspace.aides)
			if (!placed.includes(`agent:${aide.id}`)) main = add(main, `agent:${aide.id}`, beside);
		for (const tab of [CHANGES, PR, CHANGESET])
			if (exists(tab) && !placed.includes(tab)) side = add(side, tab);
		if (exists(RUN) && !placed.includes(RUN)) dock = add(dock, RUN);
		for (const name of workspace.terminals) {
			if (isRunTerminal(name)) continue;
			if (!placed.includes(`terminal:${name}`)) dock = add(dock, `terminal:${name}`);
		}
		return { main, side, dock };
	});
	// Forget closed job terminals so a later run does not restore an old tab.
	$effect(() => {
		for (const area of ['main', 'side', 'dock'] as const) {
			const layout = arrangement.current[area];
			if (!layout) continue;
			const next = prune(layout, (tab) => {
				const terminal = terminalOf(tab);
				return !terminal || !jobOf(terminal) || workspace.terminals.includes(terminal);
			});
			if (next !== layout) arrangement.current = { ...arrangement.current, [area]: next };
		}
	});
	const main = $derived(layouts.main);
	const dock = $derived(layouts.dock);
	const everywhere = () =>
		(['main', 'side', 'dock'] as const).flatMap((area) => tabsOf(layouts[area]));
	const areaOf = (tab: string) =>
		(['main', 'side', 'dock'] as const).find((area) => tabsOf(layouts[area]).includes(tab));
	// A file arriving from the daemon opens the scratchpad once. The saved layout keeps
	// it in place after edits, and a deliberate close suppresses automatic opening.
	$effect(() => {
		if (typeof git?.scratchpad?.text !== 'string' || saved.scratchpadClosed || !exists(SCRATCHPAD))
			return;
		untrack(() => {
			if (areaOf(SCRATCHPAD)) return;
			frame.current = {
				...frame.current,
				open: true,
				fold: frame.current.fold === 'side' ? null : frame.current.fold
			};
			arrangement.current = { ...saved, side: open(layouts.side, SCRATCHPAD) };
		});
	});
	const activeDiffPath = $derived.by(() => {
		const tab = pickedPull ? PULL_DIFF : 'diff';
		const area = areaOf(tab);
		if (!area || !groupsOf(layouts[area]).some((group) => group.active === tab)) return;
		if (area !== 'main' && (!frame.current.open || frame.current.fold === area)) return;
		return pickedPull ? pullDiffPath : saved.diffPath;
	});

	// The repository's tasks (FDR-006): each command runs in a terminal of its own, named
	// after its task. Running a task is starting that terminal (after the tasks it needs);
	// stopping it, closing it (and those of the tasks that need it).
	const config = $derived(workspace.archivedAt ? null : (workspace.git?.config ?? null));
	const tasks = $derived(config?.tasks ?? []);
	/** Whether there is anything to run, or something to say about the file that says so. */
	const runnable = $derived(tasks.length > 0 || !!config?.problem);
	/** Whether the configuration is still to come: a saved Run tab stays, and says so. */
	const configPending = $derived(
		!workspace.archivedAt && (!workspace.git || workspace.git.configPending)
	);
	const jobOf = (terminal?: string) =>
		terminal?.startsWith(JOB_TERMINAL) ? terminal.slice(JOB_TERMINAL.length) : undefined;
	function isRunTerminal(terminal: string) {
		const job = jobOf(terminal);
		return !!job && !SCRIPTS.some((script) => script === job);
	}
	function runLive(task: string) {
		const state = jobState(task);
		return state === 'running' || state === 'starting';
	}
	function runDefault() {
		const selected = tasks.filter((task) => task.default).map((task) => task.name);
		return selected.length ? launchTasks(selected) : showTab(RUN);
	}
	const jobTab = (job: string) => `terminal:${JOB_TERMINAL}${job}`;
	/** A task runs while its terminal is there and its command has not ended in it. */
	const isUp = (job: string) =>
		workspace.terminals.includes(JOB_TERMINAL + job) && !(JOB_TERMINAL + job in workspace.finished);
	/** How a task is: up once it listens on its ports; over, and how it went, once it ended. */
	function jobState(job: string): JobState {
		const terminal = JOB_TERMINAL + job;
		const ended = workspace.finished[terminal];
		if (workspace.terminals.includes(terminal) && ended !== undefined) return { ended };
		if (workspace.startingJobs.includes(job) || openingLinks.has(job)) return 'starting';
		return isUp(job) ? 'running' : 'stopped';
	}
	const labelOf = (task: string) => tasks.find((other) => other.name === task)?.label ?? task;

	// The commands are in a file the agent can write, and run as the user, outside any
	// sandbox the agent is in. So they are shown, and agreed to, before they first run: once
	// per command and repository. The daemon keeps what was agreed to, and runs nothing else.
	type Seen = Record<string, string>;
	type Command = Script & { name: string; label?: string };
	let asking = $state<{ jobs: Command[]; then: () => void } | null>(null);

	/**
	 * Does `then` once the person has agreed to `commands`, and to the teardown script that is
	 * to clean up after what they run (it has no moment of its own to be asked in).
	 */
	function agreedTo(commands: Command[], then: () => void) {
		const teardown: Command[] = config?.teardown ? [{ name: 'teardown', ...config.teardown }] : [];
		const unseen = [...commands, ...teardown].filter((command) => !command.approved);
		if (unseen.length === 0) return then();
		asking = { jobs: unseen, then };
	}

	/** The tasks with a command that running `names` starts, in the order they start. */
	const commandsFor = (names: string[]) =>
		startOrder(tasks, names).flatMap((name) => {
			const task = tasks.find((task) => task.name === name);
			return task?.command
				? [{ name, label: task.label, command: task.command, approved: task.approved }]
				: [];
		});

	/** Runs the setup script (again): it ran by itself when the worktree was made, if agreed to. */
	function setUp() {
		const setup = config?.setup;
		if (!setup) return;
		agreedTo([{ name: 'setup', ...setup }], async () => {
			if (!frame.current.open) toggleSide();
			mergeProblem = null;
			try {
				await runSetup({ workspaceId: id, command: setup.command });
				show('setup');
			} catch (error) {
				mergeProblem = problemOf(error, 'Could not set up');
			}
		});
	}

	async function agree() {
		if (!asking) return;
		const { jobs: unseen, then } = asking;
		asking = null;
		mergeProblem = null;
		try {
			await approveRun({ workspaceId: id, commands: unseen.map((job) => job.command) });
		} catch (error) {
			return void (mergeProblem = problemOf(error, 'Could not run that'));
		}
		then();
	}

	/** Requested links without a command stay busy until their URL answers. */
	const openingLinks = new SvelteMap<string, symbol>();

	let blocked = $state<{
		workspaceId: string;
		conflict: PortConflict & { job: string };
		retry: () => void;
	} | null>(null);

	/** Brings a task's terminal to the front: in the dock, unless it was put elsewhere. */
	function show(job: string) {
		const front = jobTab(job);
		const at = areaOf(front) ?? 'dock';
		if (at !== 'main' && !frame.current.open) toggleSide();
		arrange({ [at]: open(layouts[at], front) });
	}

	async function stop(job: string) {
		const affected = [job, ...dependentsOf(tasks, job)];
		const pending = affected.map((name) => [name, openingLinks.get(name)] as const);
		try {
			await stopJob({ workspaceId: id, job });
			for (const [name, launch] of pending) {
				if (openingLinks.get(name) !== launch) continue;
				openingLinks.delete(name);
				showWhenThere.delete(name);
			}
		} catch (error) {
			mergeProblem = problemOf(error, 'Could not stop the task');
		}
	}

	/** Links that were ready when no tab could be opened for them: offered in the Tasks tab. */
	const readyLinks = new SvelteMap<string, string>();

	/** Tasks whose terminal is to come to the front as soon as it is there. */
	const showWhenThere = new SvelteSet<string>();
	$effect(() => {
		for (const name of showWhenThere)
			if (workspace.terminals.includes(JOB_TERMINAL + name)) {
				showWhenThere.delete(name);
				show(name);
			}
	});

	/**
	 * Runs tasks and what they need, once the person has agreed to every command that would
	 * run; then opens each one's URL. `showTerminal`: bring the terminal of the (first) task
	 * to the front once it starts.
	 */
	function launchTasks(names: string[], confirmation?: string, showTerminal = false) {
		const workspaceId = id;
		const commands = commandsFor(names);
		const seen: Seen = Object.fromEntries(commands.map((job) => [job.name, job.command]));
		agreedTo(commands, async () => {
			if (showTerminal) showWhenThere.add(names[0]);
			// a new tab has to be opened while the click still counts; where to comes later
			// (`window` is the name of a snippet in here)
			const tabs = new SvelteMap<string, Window | null>();
			for (const name of names) {
				readyLinks.delete(name);
				const leads = tasks.find((task) => task.name === name)?.href;
				if (leads && !('geordiDesktop' in globalThis))
					tabs.set(name, globalThis.open('about:blank', '_blank'));
			}
			const links = names.filter(
				(name) => tasks.find((task) => task.name === name)?.command === null
			);
			const launch = Symbol();
			for (const name of links) openingLinks.set(name, launch);
			mergeProblem = null;
			try {
				const results = await runTasks({ workspaceId, tasks: names, seen, confirmation });
				// its terminal may be reported after this: it stays asked for, unless it did not start
				if (results.some((result) => result.stopped || result.problem || result.conflict))
					showWhenThere.delete(names[0]);
				const problems = new SvelteSet<string>();
				for (const { name, href, problem } of results) {
					if (problem) problems.add(problem);
					if (!href) continue;
					const tab = tabs.get(name);
					if (tab && !tab.closed) {
						tab.opener = null; // what is served there has no business with this page
						tab.location.href = href;
						tabs.delete(name);
					} else if ('geordiDesktop' in globalThis) globalThis.open(href, '_blank', 'noopener');
					else {
						readyLinks.set(name, href);
						showTab(RUN);
					}
				}
				mergeProblem = [...problems].join(' · ') || null;
				const conflict = results.find((result) => result.conflict)?.conflict;
				if (conflict)
					blocked = {
						workspaceId,
						conflict,
						retry: () =>
							launchTasks(
								results.filter((result) => result.conflict).map((result) => result.name),
								conflict.confirmation
							)
					};
			} catch (error) {
				mergeProblem = problemOf(error, 'Could not run that');
				showWhenThere.delete(names[0]);
			} finally {
				for (const tab of tabs.values()) tab?.close();
				for (const name of links) if (openingLinks.get(name) === launch) openingLinks.delete(name);
			}
		});
	}

	/**
	 * A setup script nobody has agreed to yet: it has not run, and the workspace says so,
	 * with the way to see it and agree. One that was agreed to runs by itself, and is
	 * nothing to speak of.
	 */
	const setupPending = $derived(!!config?.setup && !config.setup.approved);

	// Another agent in this workspace: a conversation of its own, in the same directory. It
	// begins as a window to write the first message in, and to say who it is for; the agent
	// is there once that is sent.
	let drafting = $state(false);
	function newConversation() {
		drafting = true;
		return DRAFT;
	}

	let focusTerminal = $state<string>();
	function newTerminal(initialCommand?: string) {
		// starts with the time, so that terminals sort, and are numbered, in the order they were opened
		const name = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 4)}`;
		starting.set(
			name,
			startTerminal({ workspaceId: id, terminal: name, cols: 80, rows: 24, initialCommand }).catch(
				() => {}
			)
		);
		focusTerminal = name;
		return `terminal:${name}`;
	}

	/** Focuses the terminal in view (or the first), or opens a new one when already in one. */
	function goToTerminal() {
		const shells = shellTabs();
		const selected = Object.values(layouts)
			.flatMap(groupsOf)
			.find((group) => group.active && shells.includes(group.active));
		const existing = selected?.active ?? shells[0];
		if (existing && !document.activeElement?.closest('.xterm')) showShell(existing);
		else openNewTerminal();
	}
	function showShell(tab: string) {
		focusTerminal = terminalOf(tab);
		showTab(tab);
	}
	/** Terminals without a job in them, in the order they were opened. */
	const shellTabs = () => everywhere().filter((tab) => terminalOf(tab) && !jobOf(terminalOf(tab)));
	function openNewTerminal(initialCommand?: string) {
		if (!frame.current.open) toggleSide();
		arrange({ dock: open(dock, newTerminal(initialCommand)) });
	}

	/** Remembers a new arrangement. Run terminals can be reopened from the job row. */
	function arrange(next: Partial<Record<Area, Layout>>, diffPath = saved.diffPath) {
		const after = { ...layouts, ...next };
		const remaining = Object.values(after).flatMap(tabsOf);
		if (!remaining.includes(DRAFT)) drafting = false;
		// A closed terminal hands the keyboard to the terminal shown in its place.
		const before = new Map(
			Object.values(layouts)
				.flatMap(groupsOf)
				.map((g) => [g.id, g.active])
		);
		for (const group of Object.values(after).flatMap(groupsOf)) {
			const was = before.get(group.id);
			if (was && terminalOf(was) && !remaining.includes(was) && terminalOf(group.active ?? ''))
				focusTerminal = terminalOf(group.active!);
		}
		const previousTabs = everywhere();
		for (const tab of previousTabs) {
			const terminal = terminalOf(tab);
			const source = sourceOf(tab);
			if (source && !remaining.includes(tab)) citations.delete(source);
			if (!remaining.includes(tab)) snapshots.delete(tab);
			const aide = aideOf(tab);
			// Its live workspace keeps the tab in place until archiving succeeds.
			if (aide && !remaining.includes(tab)) {
				void archiveWorkspace(aide.id, aide.title).then(() => {
					const problem = archiveProblems[aide.id];
					if (problem) mergeProblem = problem;
				});
				return;
			}
			if (terminal && !remaining.includes(tab) && !isRunTerminal(terminal)) {
				terminalTitles.delete(tab);
				starting.delete(terminal);
				const job = jobOf(terminal);
				if (job) stop(job);
				else closeTerminal({ workspaceId: id, terminal }).catch(() => {});
			}
		}
		// Using a folded sheet's tabs, or opening a window in it, unfolds it; closing one doesn't.
		const folded = frame.current.fold;
		if (folded && next[folded]) {
			const tabs = new Set(tabsOf(after[folded]));
			if (tabsOf(layouts[folded]).every((tab) => tabs.has(tab)))
				frame.current = { ...frame.current, fold: null };
		}
		remember(after, diffPath);
		arrangement.current = {
			...after,
			diffPath: remaining.includes('diff') ? diffPath : undefined,
			scratchpadClosed: remaining.includes(SCRATCHPAD)
				? undefined
				: saved.scratchpadClosed || previousTabs.includes(SCRATCHPAD) || undefined
		};
	}

	// Showing another window is a step in the page's history, so that going back shows the
	// windows that were shown before (shallow routing: the URL stays the same).
	const shownIn = (layouts: Record<Area, Layout>) =>
		Object.values(layouts)
			.flatMap(groupsOf)
			.flatMap((group) => (group.active ? [group.active] : []))
			.sort();
	const windowsOf = (layouts: Record<Area, Layout>, diffPath?: string) => {
		const shown = shownIn(layouts);
		return { shown, diffPath: shown.includes('diff') ? diffPath : undefined };
	};
	const sameShown = (a: App.PageState['windows'], b: App.PageState['windows']) =>
		!!a && !!b && a.diffPath === b.diffPath && a.shown.join() === b.shown.join();
	function remember(after: Record<Area, Layout>, diffPath?: string) {
		// before the arrangement changes: `layouts` is still what was shown
		const windows = windowsOf(after, diffPath);
		const before = windowsOf(layouts, saved.diffPath);
		if (sameShown(windows, before) || sameShown(windows, page.state.windows)) return;
		if (!page.state.windows) replaceState('', { ...page.state, windows: before });
		pushState('', { ...page.state, windows });
	}
	// Back or forward: show again what was shown there, where it still is.
	$effect(() => {
		const windows = page.state.windows;
		if (!windows || page.params.id !== id) return;
		untrack(() => {
			if (sameShown(windows, windowsOf(layouts, saved.diffPath))) return;
			const next = { ...layouts };
			for (const tab of windows.shown) {
				const area = areaOf(tab);
				if (area) next[area] = open(next[area], tab);
			}
			arrangement.current = {
				...next,
				diffPath: windows.diffPath ?? saved.diffPath,
				scratchpadClosed: saved.scratchpadClosed
			};
		});
	});

	/** Move a window between areas in one arrangement change. */
	const receive =
		(to: Area) => (tab: string, groupId: string, zone: Zone, before?: string | null) => {
			const from = areaOf(tab);
			if (!from || from === to) return;
			const placed = insert(layouts[to], tab, groupId, zone, before);
			// nowhere to put it (the group is gone): leave the window where it is
			if (placed === layouts[to]) return;
			arrange({ [to]: placed, [from]: close(layouts[from], tab) });
		};
	function promote(tab: string) {
		if (chatGroup) receive('main')(tab, chatGroup, 'center');
	}
	/** Where a window belongs beside the main area, if it does. */
	const homeOf = (tab: string): Area | undefined =>
		tab === CHANGES || tab === PR || tab === CHANGESET || tab === SCRATCHPAD
			? 'side'
			: tab === RUN || terminalOf(tab)
				? 'dock'
				: undefined;
	/** Send a window from the main area back to where it belongs. */
	function demote(tab: string) {
		const home = homeOf(tab);
		const group = home && groupsOf(layouts[home])[0];
		if (!home || !group || !workspace.worktree) return;
		if (!frame.current.open) toggleSide();
		receive(home)(tab, group.id, 'center');
	}

	/** The conversation stays where it is, and what a workspace always has can't be closed. */
	const movable = (tab: string) => tab !== CHAT;
	const closable = (tab: string) =>
		tab !== CHAT &&
		tab !== CHANGES &&
		tab !== PR &&
		tab !== CHANGESET &&
		tab !== RUN &&
		// not from under an agent at work
		aideOf(tab)?.status !== 'running';

	/** Focus the tab where it is, or open the scratchpad beside the conversation. */
	const showTab = (tab: string, diffPath = saved.diffPath) => {
		const area = areaOf(tab) ?? (tab === SCRATCHPAD ? 'side' : 'main');
		if (area !== 'main' && !frame.current.open) toggleSide();
		arrange({ [area]: open(layouts[area], tab, chatGroup) }, diffPath);
	};
	// Double-clicked in the sidebar: the conversation comes to the front, ready to write in.
	let focusConversation = $state<string>();
	function openConversation(conversation: string) {
		showTab(conversation === id ? CHAT : `agent:${conversation}`);
		focusConversation = conversation;
	}
	$effect(() => {
		const conversation = foreground.take(id);
		if (conversation) untrack(() => openConversation(conversation));
	});
	function messageSupervisor(
		event: MouseEvent,
		supervisor: NonNullable<WorkspaceLive['supervisor']>
	) {
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
			return;
		if (supervisor.viewId === id) {
			event.preventDefault();
			openConversation(supervisor.id);
		} else {
			foreground.ask(supervisor.viewId, supervisor.id);
		}
	}
	function openTurn(changes: TurnChanges, workspaceId = id) {
		selectedTurn = { ...changes, workspaceId };
		showTab(TURN);
	}
	let diffSelection = $state(0);
	function openDiff(path: string) {
		diffSelection++;
		showTab('diff', path);
	}
	function openDisplayedDiff(path: string) {
		if (!pickedPull) {
			openDiff(path);
			return;
		}
		pullDiffPath = path;
		showTab(PULL_DIFF);
	}
	function openCommentedDiff(path: string, pull?: string) {
		pickPull(pull ?? null);
		openDisplayedDiff(path);
	}

	// Its conversations link the files it has changed to their diffs. The list is compared as
	// text: the changes are new with every update, and each new set renders every reply again.
	const changedList = $derived(
		workspace.git?.changes?.files.map((file) => file.path).join('\n') ?? ''
	);
	const changedPaths = $derived(new Set(changedList.split('\n').filter(Boolean)));
	const citations = new SvelteMap<string, { line?: number }>();

	// Paths its conversations name that may be files or directories: asked of the daemon
	// together, once each, since a reply names many and renders again with every word it gets.
	type Kind = 'file' | 'folder' | null;
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, never shown
	const kinds = new Map<string, Promise<Kind>>();
	let kindBatch: Map<string, (kind: Kind) => void> | undefined;
	function kindOf(path: string) {
		const known = kinds.get(path);
		if (known) return known;
		const answer = new Promise<Kind>((done) => {
			if (!kindBatch) {
				// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, never shown
				const batch = (kindBatch = new Map());
				queueMicrotask(() => {
					kindBatch = undefined;
					const paths = [...batch.keys()];
					for (let i = 0; i < paths.length; i += 100) {
						const some = paths.slice(i, i + 100);
						findPaths({ workspaceId: id, paths: some }).then(
							({ files, folders }) =>
								some.forEach((path) =>
									batch.get(path)!(
										files.includes(path) ? 'file' : folders.includes(path) ? 'folder' : null
									)
								),
							() => some.forEach((path) => (kinds.delete(path), batch.get(path)!(null)))
						);
					}
				});
			}
			kindBatch.set(path, done);
		});
		kinds.set(path, answer);
		return answer;
	}

	setChangedFiles({
		get paths() {
			return changedPaths;
		},
		get root() {
			return workspace.worktree?.path;
		},
		openSource(path, line) {
			citations.set(path, { line });
			showTab(`source:${path}`);
		},
		open: openDiff,
		kindOf,
		openFolder: (path) =>
			void openFolder({ workspaceId: id, path }).catch((error) =>
				console.warn(`Could not open ${path}:`, error)
			),
		download(path) {
			const link = document.createElement('a');
			link.href =
				resolve('/workspaces/[id]/download', { id }) + '?' + new URLSearchParams({ path });
			link.download = path.split('/').pop()!;
			link.click();
		},
		reveal: (path) =>
			void revealFile({ workspaceId: id, path }).catch((error) =>
				console.warn(`Could not show ${path}:`, error)
			)
	});

	const askingAgent = $derived([workspace, ...workspace.aides].find((agent) => agent.asking));
	let questionTarget = $state<{ owner: string; id: string; done(): void }>();

	// Consume the link once so the same question can be opened again after switching tabs.
	$effect(() => {
		if (page.params.id !== id || !page.url.searchParams.has('question')) return;
		untrack(() => {
			void goto(resolve('/workspaces/[id]', { id }), {
				shallow: true,
				replace: true,
				state: page.state
			});
			const question = askingAgent?.transcript.find(
				(item) =>
					item.kind === 'question' &&
					item.open &&
					item.route !== 'parent' &&
					item.blocking !== false
			);
			if (!askingAgent || question?.kind !== 'question') return;
			showTab(askingAgent.id === id ? CHAT : `agent:${askingAgent.id}`);
			questionTarget = {
				owner: askingAgent.id,
				id: question.id,
				done: () => (questionTarget = undefined)
			};
		});
	});

	// A link to an agent working alongside leads here, to its conversation (`?agent=`). So
	// does beginning one: it takes the place of the window it was begun in.
	$effect(() => {
		const requested = page.url.searchParams.get('agent');
		if (!requested || page.params.id !== id) return;
		const tab = requested === id ? CHAT : `agent:${requested}`;
		untrack(() => {
			const at = areaOf(tab);
			if (!at) return;
			void goto(resolve('/workspaces/[id]', { id }), {
				shallow: true,
				replace: true,
				state: page.state
			});
			const begun = tab !== CHAT && areaOf(DRAFT);
			if (!begun) return showTab(tab);
			const group = groupsOf(layouts[begun]).find((group) => group.tabs.includes(DRAFT))!.id;
			arrange(
				begun === at
					? { [at]: close(move(layouts[at], tab, group, 'center', DRAFT), DRAFT) }
					: {
							[at]: close(layouts[at], tab),
							[begun]: close(insert(layouts[begun], tab, group, 'center', DRAFT), DRAFT)
						}
			);
		});
	});

	// A workspace's pull request number in the sidebar leads here, to its pull request
	// (`?tab=pr`), once it is known.
	$effect(() => {
		if (page.url.searchParams.get('tab') !== 'pr' || page.params.id !== id || !shownPull) return;
		untrack(() => {
			void goto(resolve('/workspaces/[id]', { id }), {
				shallow: true,
				replace: true,
				state: page.state
			});
			showTab(PR);
		});
	});

	/** The group the conversation is in: where diffs open. */
	const chatGroup = $derived(groupsOf(main).find((group) => group.tabs.includes(CHAT))?.id);

	// What could happen next (FDR-003), from where the changes and the pull request stand.
	/**
	 * The workspace had a worktree, and it is no longer there: removed outside Geordi. Not
	 * while the agent is at work, which is when it comes back.
	 */
	const worktreeGone = $derived(
		!!workspace.worktree && !!checked?.missing && !running && !workspace.archivedAt
	);
	/** Terminals are for a workspace with a worktree to work in. */
	const terminalsOpen = $derived(!workspace.archivedAt && !!workspace.worktree && !worktreeGone);
	const standingState = $derived(
		workspace.archivedAt
			? { archived: true, changes: null, upstream: null }
			: !checked?.changes
				? null
				: {
						changes: checked.changes,
						upstream: checked.upstream,
						failed: workspace.lastTurn === 'failed',
						child: !!workspace.parentId,
						locked: workspace.locked
					}
	);
	// A worktree that is gone is where the workspace stands, and bringing it back the next step.
	const actions = $derived<WorkspaceAction[]>(
		worktreeGone
			? [{ id: 'restore-worktree', label: 'Restore', icon: 'icon-[lucide--rotate-ccw]' }]
			: standingState
				? actionsFor(standingState)
				: []
	);
	// Until the daemon has said how the worktree stands, say that it is being asked.
	const standing = $derived<WorkspaceStanding | null>(
		worktreeGone
			? { label: 'Worktree removed', tone: 'neutral', icon: 'icon-[lucide--folder-x]' }
			: standingState
				? standingOf(standingState)
				: workspace.worktree && !workspace.archivedAt
					? {
							label: 'Checking…',
							tone: 'neutral',
							icon: 'icon-[lucide--circle-dashed] motion-safe:animate-checks-spin'
						}
					: null
	);
	// An action is under way while its message waits, or is what the agent is working on.
	const pending = $derived.by(() => {
		const asked = [...workspace.queue];
		const last = workspace.transcript.findLast((item) => item.kind === 'user');
		if (running && last?.kind === 'user') asked.push(last.text);
		return actions
			.filter((action) =>
				action.prompt
					? asked.includes(action.prompt) || (action.id === 'merge-upstream' && updating)
					: pullActionPending(id, action) ||
						(action.id === 'restore-workspace' && restoringWorkspace) ||
						(action.id === 'archive' && leaving) ||
						(action.id === 'continue' && continuing)
			)
			.map((a) => a.id);
	});

	/** Why archiving didn't work, if it didn't. */
	const archiveProblem = $derived(archiveProblems[id]);

	/** It is being archived right now, which takes a moment. */
	const leaving = $derived(beingArchived.has(id));

	/** Why merging (or restoring the worktree) didn't work, if it didn't. */
	let mergeProblem = $state<string | null>(null);

	let restoringWorkspace = $state(false);
	async function reopen() {
		restoringWorkspace = true;
		mergeProblem = null;
		try {
			await restoreWorkspace(id);
			if (page.params.id === id && workspace.worktreeId !== id) await invalidateAll();
		} catch (error) {
			mergeProblem = problemOf(error, 'Could not restore the workspace');
		} finally {
			restoringWorkspace = false;
		}
	}

	async function restore() {
		mergeProblem = null;
		try {
			await restoreWorktree(id);
		} catch (error) {
			mergeProblem = problemOf(error, 'Could not restore the worktree');
		}
	}

	/** The latest of its base branch is being brought in right now, by Geordi itself. */
	let updating = $state(false);

	async function update(prompt: string) {
		mergeProblem = null;
		updating = true;
		try {
			await updateWorkspace({ workspaceId: id, prompt });
		} catch (error) {
			mergeProblem = problemOf(error, 'Could not update the branch');
		} finally {
			updating = false;
		}
	}

	/** The workspace is being moved to a new branch right now, to carry on with new work. */
	let continuing = $state(false);

	async function carryOn() {
		mergeProblem = null;
		continuing = true;
		try {
			await continueWorkspace(id);
			// on with the new work: the conversation, ready to write in
			openConversation(id);
		} catch (error) {
			mergeProblem = problemOf(error, 'Could not continue the workspace');
		} finally {
			continuing = false;
		}
	}

	/** Whether any agent is at work in the workspace: its own, or one working alongside. */
	const working = $derived(running || workspace.aides.some((aide) => aide.status === 'running'));
	/**
	 * What is offered now: not publishing while an agent is at work (`PUBLISHING`). One that
	 * was asked for already stays, to show that it is under way. Continuing moves the files
	 * under every agent in the worktree: it waits until none is at work.
	 */
	const offered = $derived(
		actions
			.filter(
				(action) => !working || !PUBLISHING.includes(action.id) || pending.includes(action.id)
			)
			.map((action) =>
				working && action.id === 'continue'
					? { ...action, unavailable: 'Continue once the agent is done' }
					: action
			)
	);

	async function askForTasks(text: string) {
		await say({ workspaceId: id, text });
		openConversation(id);
	}

	async function act(action: WorkspaceAction) {
		// Geordi's to do where git can, the agent's where it takes judgement
		if (action.id === 'merge-upstream' && action.prompt) update(action.prompt);
		else if (action.prompt) say({ workspaceId: id, text: action.prompt, action: action.id });
		else if (action.pullNumber) {
			mergeProblem = null;
			await runPullAction(id, action);
		} else if (action.id === 'restore-worktree') restore();
		else if (action.id === 'restore-workspace') await reopen();
		else if (action.id === 'continue') carryOn();
		else if (action.id === 'archive') void archiveAndNavigate(workspace);
	}

	// Everything in the workspace to go to, or do, found by typing a few letters of it.
	let palette = $state(false);
	const commandList = $derived(
		workspaceCommands({
			conversations: [
				{ tab: CHAT, label: agentName[workspace.agent], icon: 'icon-[lucide--message-square]' },
				...workspace.aides.map((aide) => ({
					tab: `agent:${aide.id}`,
					label: aide.title,
					icon: 'icon-[lucide--message-square]',
					keywords: agentName[aide.agent]
				})),
				...[...reviewers].map(([tab, { child, parentName }]) => ({
					tab,
					label: child.title || 'Subagent',
					icon: 'icon-[lucide--bot]',
					keywords: parentName
				}))
			],
			canBegin: !workspace.archivedAt,
			shells: terminalsOpen
				? shellTabs()
						.sort()
						.map((tab, index) => ({
							tab,
							title: terminalTitles.get(tab) || `Terminal ${index + 1}`
						}))
				: null,
			canRunDefault: runnable && !workspace.archivedAt,
			// nothing to run without a worktree to run it in
			tasks: !terminalsOpen
				? []
				: tasks.map(({ name, label, command }) => ({
						name,
						label: label ?? name,
						live: !!command && runLive(name),
						opens: !command
					})),
			outputs: workspace.terminals
				.filter(isRunTerminal)
				.map((terminal) => jobOf(terminal)!)
				.map((name) => ({ name, label: labelOf(name) })),
			windows: (
				[
					[SCRATCHPAD, 'Scratchpad', SCRATCHPAD_ICON],
					[CHANGES, 'Changes', 'icon-[lucide--file-diff]'],
					[COMBINED, 'Combined diff', 'icon-[lucide--files]'],
					[PR, `Pull request #${shownPull?.number}`, 'icon-[lucide--git-pull-request]'],
					[CHANGESET, 'Changeset', 'icon-[lucide--package]'],
					[RUN, 'Run', 'icon-[lucide--play]']
				] as const
			)
				.filter(([tab]) => exists(tab))
				.map(([tab, label, icon]) => ({ tab, label, icon })),
			sideOpen: workspace.archivedAt ? null : frame.current.open,
			changedFiles: git?.changes?.files.map((file) => file.path) ?? [],
			actions: offered.filter((action) => !pending.includes(action.id) && !action.unavailable),
			locked: workspace.archivedAt ? null : workspace.locked,
			snoozed: workspace.archivedAt || !listed ? null : listed.snoozedUntil != null,

			show: (tab) => {
				if (terminalOf(tab)) return showShell(tab);
				if (tab === CHAT) return openConversation(id);
				showTab(tab);
			},
			newConversation: () => showTab(newConversation()),
			terminal: goToTerminal,
			newTerminal: openNewTerminal,
			runDefault,
			runTask: (name) => launchTasks([name]),
			stop,
			showOutput: show,
			toggleSide,
			openDiff,
			act: (action) => void act(action),
			lock: (locked) => void lockWorkspace({ workspaceId: workspace.id, locked }),
			snooze: (until) => {
				if (listed) void snoozeAndNavigate(listed, until, !showSnoozed.current);
			}
		})
	);
</script>

<svelte:head><title>{workspace.title} · Geordi</title></svelte:head>

<svelte:window
	onkeydowncapture={(event) => {
		// before a terminal or the reply box can make them their own
		if (pressed(event, 'palette')) {
			event.preventDefault();
			if (!event.repeat) palette = !palette;
		} else if (!runShortcut(event, commandList)) return;
		event.stopPropagation();
	}}
/>

<!-- A count at the end of a tab: nearer the tab's edge than text would be, being a shape itself. -->
{#snippet count(n: number)}
	<span class="-mr-1 flex"><Badge>{n}</Badge></span>
{/snippet}

{#snippet tab(tab: string)}
	{@const snapshot = snapshots.get(tab)}
	{@const reviewer = reviewers.get(tab)}
	{@const path = tab === PULL_DIFF ? pullDiffPath : tab === 'diff' ? saved.diffPath : sourceOf(tab)}
	{#if snapshot}
		<span class="icon-[lucide--messages-square] size-3.5 shrink-0"></span>
		<span class="truncate" title={snapshot.title}>{snapshot.title}</span>
	{:else if tab === COMBINED}
		<span class="icon-[lucide--files] size-3.5 shrink-0"></span>
		<span>Combined diff</span>
		{#if pickedPull}<span class="text-muted">#{pickedPull}</span>{/if}
	{:else if tab === TURN}
		<span class="icon-[lucide--file-diff] size-3.5 shrink-0"></span>
		<span>Turn {selectedTurn?.number} changes</span>
	{:else if tab === RUN}
		<RunTab tasks={tasks.filter((task) => task.command)} stateOf={jobState} />
	{:else if tab === CHANGES}
		<span class="icon-[lucide--file-diff] size-3.5 shrink-0"></span>
		<span class="truncate">Changes</span>
		{#if pickedPull}<span class="text-muted">#{pickedPull}</span>{/if}
		{#if displayedChanges?.changes?.files.length}
			{@const files = displayedChanges.changes.files}
			<DiffStat
				added={files.reduce((sum, file) => sum + (file.added ?? 0), 0)}
				removed={files.reduce((sum, file) => sum + (file.removed ?? 0), 0)}
			/>
		{/if}
	{:else if tab === PR && shownPull}
		<PullRequestTab pull={shownPull} />
	{:else if tab === CHANGESET}
		{@const added = addedNoteCount(git?.release?.packages ?? [])}
		<span class="icon-[lucide--package] size-3.5 shrink-0"></span>
		<span class="truncate">Changeset</span>
		{#if added > 0}{@render count(added)}{/if}
	{:else if tab === SCRATCHPAD}
		<span class={['size-3.5 shrink-0', SCRATCHPAD_ICON]}></span>
		<span class="truncate">Scratchpad</span>
	{:else if path}
		<span
			class={[
				'size-3.5 shrink-0',
				sourceOf(tab) ? 'icon-[lucide--file-text]' : 'icon-[lucide--file-diff]'
			]}
		></span>
		<span class="truncate code-dense" title={path}>{path.split('/').at(-1)}</span>
		{#if tab === PULL_DIFF}<span class="text-muted">#{pickedPull}</span>{/if}
	{:else if terminalOf(tab)}
		{@const job = jobOf(terminalOf(tab))}
		{#if job}
			<!-- running; or over, and how it went: its output is still there to be read -->
			<JobMark
				state={jobState(job)}
				listens={(tasks.find((task) => task.name === job)?.ports.length ?? 1) > 0}
			/>
			<span class="truncate">{labelOf(job)}</span>
		{:else}
			{@const terminals = everywhere()
				.filter((other) => terminalOf(other) && !jobOf(terminalOf(other)))
				.sort()}
			{@const title = terminalTitles.get(tab) || `Terminal ${terminals.indexOf(tab) + 1}`}
			<span class="icon-[lucide--square-terminal] size-3.5 shrink-0"></span>
			<span class="truncate" {title}>{title}</span>
		{/if}
	{:else if tab === DRAFT}
		<span class="icon-[lucide--message-square-plus] size-3.5 shrink-0"></span>
		<span class="truncate">New conversation</span>
	{:else if reviewer}
		<ConversationTab
			subagent="native"
			source={() => ({
				title: reviewer.child.title || 'Subagent',
				parent: reviewer.parentName,
				transcript: reviewer.child.items
			})}
			agent={reviewer.owner.agent}
			title={reviewer.child.title || 'Subagent'}
			running={reviewer.child.state === 'running'}
		/>
	{:else if aideOf(tab)}
		{@const aide = aideOf(tab)!}
		<ConversationTab
			source={() => ({
				title: aide.title,
				transcript: aide.transcript,
				senders: { ...workspace.senders, [workspace.id]: workspace.title }
			})}
			agent={aide.agent}
			title={aide.title}
			subagent={aide.supervisor ? 'delegated' : undefined}
			running={aide.status === 'running'}
			waiting={waiting(aide)}
		/>
	{:else}
		<ConversationTab
			source={() => ({
				title: workspace.title,
				transcript: workspace.transcript,
				senders: workspace.senders
			})}
			agent={workspace.agent}
			subagent={workspace.supervisor ? 'delegated' : undefined}
			{running}
			waiting={waiting(workspace)}
		/>
	{/if}
{/snippet}

<!-- what can be done with a window, beside its tabs -->
{#snippet tools({ active: tab, tabs }: Group)}
	{#if tab}
		{@const conversation = tab === CHAT ? workspace : aideOf(tab)}
		{#if conversation?.tokenUsage && (tab !== CHAT || workspace.aides.length || workspace.workspaceTokenUsage?.totalTokens !== conversation.tokenUsage.totalTokens)}
			<TokenUsage usage={conversation.tokenUsage} label="Conversation tokens" />
		{/if}
		{@const snapshot = snapshots.get(tab)}
		{#if snapshot}<MessageCopy text={snapshot.text} label="Copy conversation" />{/if}
		<WindowTools tools={windowTools.get(tab) ?? []} wrap={wrapLines} />
		{@const scope = tab === PULL_DIFF ? (pickedPull ?? undefined) : undefined}
		{@const shownFile =
			tab === PULL_DIFF
				? pullDiffFile
				: tab === 'diff'
					? git?.changes?.files.find((file) => file.path === saved.diffPath)
					: undefined}
		{#if shownFile}
			<DiffViewedButton
				workspaceId={id}
				file={shownFile}
				files={scope ? reviewFiles : git?.changes?.files}
				pull={scope}
				loading={scope ? !!pullReview?.loading : diffsLoading.has(diffKey(id, shownFile.path))}
				sections={config?.sections}
				view={changesView.current}
				onopen={scope ? openDisplayedDiff : openDiff}
			/>
		{/if}
	{/if}
	{#if tabs.includes(RUN)}
		<RunTools {tasks} shortcut="runDefault" stateOf={jobState} {runDefault} {stop} />
	{/if}
{/snippet}

{#snippet window(tab: string)}
	{@const reviewer = reviewers.get(tab)}
	{@const path = tab === 'diff' ? saved.diffPath : undefined}
	{@const terminal = terminalOf(tab)}
	{@const source = sourceOf(tab)}
	{@const snapshot = snapshots.get(tab)}
	{#if snapshot}
		<FileView path="conversation.md" current={snapshot.text} ontools={toolsIn(tab)}>
			{#snippet rendered()}
				<div class="mx-auto flex max-w-3xl flex-col gap-6 wrap-anywhere">
					<ConversationPreview text={snapshot.text} count={snapshot.count} />
				</div>
			{/snippet}
		</FileView>
	{:else if tab === COMBINED}
		<div class="scroller space-y-2 p-3">
			{#if reviewWarning}<Notice>{reviewWarning}</Notice>{/if}
			{#if displayedChanges?.unavailable}
				<p class="text-sm text-muted">{displayedChanges.unavailable}</p>
			{:else if !displayedChanges?.changes}
				<Loading label="Loading the changes…" />
			{:else if pickedPull && reviewFiles}
				{@const pull = pickedPull}
				{#each reviewFiles as file (JSON.stringify([pull, file.path]))}
					<DiffSection
						path={file.path}
						added={file.added}
						removed={file.removed}
						viewed={isViewed(id, file, pull)}
						onviewed={file.version ? (on) => setViewed(id, file, on, pull) : undefined}
						loading={pullReview?.loading}
					>
						<PullDiffFile
							workspaceId={id}
							{pull}
							pullBranch={reviewPull?.branch}
							{file}
							ontools={toolsIn(tab)}
							lazy
						/>
					</DiffSection>
				{:else}
					<p class="text-sm text-muted">No changes yet</p>
				{/each}
			{:else}
				{#each displayedChanges.changes.files as file (file.path)}
					<DiffSection
						path={file.path}
						added={file.added}
						removed={file.removed}
						viewed={isViewed(id, file)}
						onviewed={file.version ? (on) => setViewed(id, file, on) : undefined}
						loading={diffsLoading.has(diffKey(id, file.path))}
					>
						<CombinedDiffFile
							workspaceId={id}
							path={file.path}
							version={git?.version ?? 0}
							ontools={toolsIn(tab)}
						/>
					</DiffSection>
				{:else}
					<p class="text-sm text-muted">No changes yet</p>
				{/each}
			{/if}
		</div>
	{:else if tab === TURN && selectedTurn}
		{@const turn = selectedTurn}
		<div class="scroller px-3 pb-4">
			{#key turn}
				<header
					class="flex items-center gap-3 px-2 py-3"
					title="Worktree changes during this turn, including concurrent edits"
				>
					<h2 class="text-base heading">
						{turn.diff.files.length}
						{turn.diff.files.length === 1 ? 'file' : 'files'} changed
					</h2>
					<DiffStat added={turn.diff.added} removed={turn.diff.removed} />
				</header>
				<PatchView
					diff={turn.diff}
					collapsible
					wrap={wrapLines.current}
					ontools={toolsIn(tab)}
					load={offline
						? undefined
						: async (path) =>
								getTurnFile({ workspaceId: turn.workspaceId, turn: turn.number, path })}
				/>
			{/key}
		</div>
	{:else if tab === RUN}
		<RunPane
			{tasks}
			stateOf={jobState}
			hasTerminal={(name) => workspace.terminals.includes(JOB_TERMINAL + name)}
			run={(name, showTerminal) => launchTasks([name], undefined, showTerminal)}
			{stop}
			{show}
			loading={configPending}
		>
			{#each readyLinks as [name, href] (name)}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the task URL belongs to its local server -->
				<a class="item" {href} target="_blank" rel="noopener">Open {labelOf(name)} in browser</a>
			{/each}
			{#if config?.problem}
				<Notice>The repository's configuration can't be read: {config.problem}</Notice>
			{/if}
		</RunPane>
	{:else if tab === CHANGES}
		{#if reviewWarning}
			<div class="px-3 pt-2"><Notice>{reviewWarning}</Notice></div>
		{/if}
		<Changes
			git={displayedChanges}
			activePath={activeDiffPath}
			gone={!pickedPull && worktreeGone ? (workspace.worktree?.branch ?? null) : null}
			onopen={openDisplayedDiff}
			onopencombined={() => showTab(COMBINED)}
			bind:view={changesView.current}
			bind:folds={changesFolds.current}
			sections={config?.sections}
			viewed={(file) => isViewed(id, file, pickedPull ?? undefined)}
			onviewed={(file, on) => setViewed(id, file, on, pickedPull ?? undefined)}
			picture={pickedPull
				? undefined
				: (path) =>
						`${resolve('/workspaces/[id]/picture', { id })}?file&v=${git?.version ?? 0}&path=${encodeURIComponent(path)}`}
			target={!pickedPull && !pull ? compareWith : undefined}
			scope={pickedPull || pulls.length ? changesScope : undefined}
		/>
		{#snippet changesScope()}
			<ChangesScope {pulls} picked={pickedPull} onpick={pickPull} />
		{/snippet}
		<!-- a pull request's target is chosen where the pull request is: then it is just a name -->
		{#snippet compareWith(name: string)}
			<BranchPicker
				repoId={workspace.repoId}
				main={workspace.base ? undefined : name}
				label="Compared with"
				icon="icon-[lucide--git-compare]"
				without={workspace.worktree?.branch}
				title="The branch the changes are compared with"
				bind:value={
					() => workspace.base ?? '',
					(base) =>
						void setBase({ workspaceId: id, base: base || null }).catch((error) =>
							console.warn(`Could not compare with ${base}:`, error)
						)
				}
			/>
		{/snippet}
	{:else if tab === PR && shownPull}
		<PullRequestPane pull={shownPull}>
			{#snippet description(text: string)}<Markdown {text} />{/snippet}
			{#snippet actions()}
				<Button
					variant="ghost"
					icon="icon-[lucide--file-diff]"
					onclick={() => {
						pickPull(shownPull.number);
						showTab(CHANGES);
					}}
				>
					Review changes
				</Button>
			{/snippet}
		</PullRequestPane>
	{:else if tab === CHANGESET}
		{#if git?.release}
			<Changeset
				plan={git.release}
				onsave={(path, original, body) =>
					editReleaseNote({ workspaceId: id, path, original, body })}
				onopen={openDiff}
				onallow={(command) =>
					approveRun({ workspaceId: id, commands: [command] }).catch(
						(error) => (mergeProblem = problemOf(error, 'Could not note that'))
					)}
			/>
		{:else}
			<Loading label="Loading the changeset…" />
		{/if}
	{:else if tab === SCRATCHPAD}
		{#if git?.scratchpad}
			<Scratchpad
				text={git.scratchpad.text ?? ''}
				onsave={(text) => editScratchpad({ workspaceId: id, text })}
			/>
		{:else}
			<Loading label="Loading the scratchpad…" />
		{/if}
	{:else if tab === PULL_DIFF && pickedPull && pullDiffPath}
		{#key JSON.stringify([pickedPull, pullDiffPath])}
			<div class="scroller">
				{#if pullDiffFile}
					<PullDiffFile
						workspaceId={id}
						pull={pickedPull}
						pullBranch={reviewPull?.branch}
						file={pullDiffFile}
						ontools={toolsIn(tab)}
					/>
				{:else if displayedChanges?.unavailable || reviewFiles}
					<DiffComments workspaceId={id} pull={pickedPull} path={pullDiffPath} patch={null}>
						<p class="p-5 text-sm text-muted">
							{displayedChanges?.unavailable ?? 'This file is no longer part of the pull request.'}
						</p>
					</DiffComments>
				{:else}
					<Loading label="Loading the diff…" />
				{/if}
			</div>
		{/key}
	{:else if path}
		<!-- loaded again whenever the worktree's files may have changed -->
		{#key `${diffSelection}:${path}`}
			<DiffWindow workspaceId={id} {path} version={git?.version ?? 0} ontools={toolsIn(tab)} />
		{/key}
	{:else if source}
		<SourceWindow
			workspaceId={id}
			path={source}
			citation={citations.get(source)}
			version={git?.version ?? 0}
			ontools={toolsIn(tab)}
		/>
	{:else if terminal}
		<Terminal
			workspaceId={id}
			{terminal}
			ontitle={jobOf(terminal) ? undefined : (title) => terminalTitles.set(tab, title)}
			start={starting.get(terminal)}
			autofocus={focusTerminal === terminal}
			onautofocus={() => (focusTerminal = undefined)}
		/>
	{:else if tab === DRAFT}
		<!-- begun as a workspace is: say what to do, and who does it; where the reply box will be -->
		<div class="flex min-h-0 flex-1 flex-col justify-end">
			<div class="mx-auto w-full max-w-5xl px-5 pb-5">
				<NewWorkspace repos={[repo]} alongside={id} focused />
			</div>
		</div>
	{:else if reviewer}
		<MessageView
			onrun={terminalsOpen ? openNewTerminal : undefined}
			blocks={subagentBlocks(reviewer.child)}
			onstoptask={(stopId) => stopTask({ workspaceId: reviewer.owner.id, stopId })}
			background={reviewer.owner.background?.filter((task) => task.session === reviewer.child.id)}
			parentAgent={{ name: reviewer.parentName, open: () => showTab(reviewer.parentTab) }}
			agent={reviewer.owner.agent}
			running={reviewer.child.state === 'running' || reviewer.child.state === 'waiting'}
			cwd={reviewer.owner.worktree?.path}
			pictures={resolve('/workspaces/[id]/picture', { id: reviewer.owner.id })}
			onopensubagent={(child) => showTab(reviewerTab(reviewer.owner.id, child))}
		/>
	{:else if aideOf(tab)}
		{@const aide = aideOf(tab)!}
		<!-- what its own agent said there is that one's; and so on up -->
		<Conversation
			onrun={terminalsOpen ? openNewTerminal : undefined}
			workspace={aide}
			autofocus={focusConversation === aide.id}
			onautofocus={() => (focusConversation = undefined)}
			onmessagesupervisor={messageSupervisor}
			questionTarget={questionTarget?.owner === aide.id ? questionTarget : undefined}
			onopenturn={(changes) => openTurn(changes, aide.id)}
			waiting={waiting(aide)}
			onopensubagent={(child) => showTab(reviewerTab(aide.id, child))}
			senders={{ ...workspace.senders, [workspace.id]: workspace.title }}
		/>
	{:else}
		<Conversation
			onrun={terminalsOpen ? openNewTerminal : undefined}
			{workspace}
			autofocus={focusConversation === id}
			onautofocus={() => (focusConversation = undefined)}
			onmessagesupervisor={messageSupervisor}
			questionTarget={questionTarget?.owner === id ? questionTarget : undefined}
			onopenturn={openTurn}
			onopendiff={openCommentedDiff}
			waiting={waiting(workspace)}
			onopensubagent={(child) => showTab(reviewerTab(id, child))}
			senders={workspace.senders}
		/>
	{/if}
{/snippet}

<main
	{@attach previewConversations(showSnapshot)}
	class="flex h-below-bar min-w-0 flex-col overflow-hidden md:h-dvh"
>
	<TitleBar
		contentWidth={ribbonPosition.current === 'pane' && frame.current.open ? columnWidth : undefined}
	>
		<div class="min-w-0 flex-1">
			<WorkspaceHeading
				title={workspace.title}
				prompt={workspace.named ? undefined : firstPrompt}
				{columnWidth}
			/>
			<div class="flex items-center gap-3 overflow-hidden text-xs whitespace-nowrap text-muted">
				<span
					class={['flex min-w-0 items-center gap-1', workspace.worktree && 'max-w-1/2']}
					title={repo.name}
				>
					<span class="icon-[lucide--folder-git-2] size-3.5 shrink-0"></span>
					<span class="truncate">{repo.name}</span>
				</span>
				{#if workspace.worktree}
					<span class="flex min-w-0 items-center gap-1" title={workspace.worktree.path}>
						<span class="icon-[lucide--git-branch] size-3.5 shrink-0"></span>
						<span class="truncate code-dense" title={workspace.worktree.branch}>
							{workspace.worktree.branch}
						</span>
					</span>
				{/if}
				{#if workspace.workspaceTokenUsage}
					<TokenUsage
						usage={workspace.workspaceTokenUsage}
						label={workspace.worktreeId === id ? 'Workspace tokens' : 'Conversation tokens'}
					/>
				{/if}
			</div>
		</div>
		{#snippet actions()}
			<WorkspaceActions
				{standing}
				pull={standingState?.upstream?.pull}
				actions={offered}
				unreachable={workspace.archivedAt ? null : checked?.upstreamProblem}
				disabled={!workspace.archivedAt &&
					!!git?.checking &&
					git.changes?.branch !== checked?.changes?.branch}
				{pending}
				askingIn={askingAgent ? resolve('/workspaces/[id]', { id }) : undefined}
				onopenpull={() => showTab(PR)}
				onaction={act}
			/>
		{/snippet}
		{#snippet trailing()}
			{#if !workspace.archivedAt}
				<Button
					variant="ghost"
					icon={frame.current.open
						? 'icon-[lucide--panel-right-close]'
						: 'icon-[lucide--panel-right-open]'}
					label="Toggle changes and terminals ({hint('toggleSide')})"
					onclick={toggleSide}
				/>
			{/if}
		{/snippet}
	</TitleBar>

	{#if archiveProblem}
		<div class="flex items-center gap-3 px-5 py-2.5">
			<div class="min-w-0 flex-1"><Notice>{archiveProblem}</Notice></div>
			<Button variant="ghost" onclick={() => delete archiveProblems[id]}>Dismiss</Button>
		</div>
	{/if}

	{#if setupPending}
		<!-- said once, quietly, until someone has looked: it is what a new workspace would run -->
		<div class="flex items-center gap-3 px-5 py-2 text-sm text-muted">
			<span class="icon-[lucide--package-check] size-4 shrink-0"></span>
			<p class="min-w-0 flex-1 truncate">
				This repository has a setup script that nobody has agreed to yet. It has not run.
			</p>
			<Button size="sm" onclick={setUp}>Review</Button>
		</div>
	{/if}

	{#if mergeProblem || reviewProblems[id]}
		<div class="flex items-center gap-3 px-5 py-2.5">
			<div class="min-w-0 flex-1"><Notice>{mergeProblem ?? reviewProblems[id]}</Notice></div>
			<Button
				variant="ghost"
				onclick={() => {
					mergeProblem = null;
					delete reviewProblems[id];
				}}
			>
				Dismiss
			</Button>
		</div>
	{/if}

	<!-- room for a conversation to be read in, and for file names beside their line counts -->
	<Split
		dir="row"
		bare
		min={[320, 260]}
		minRatio={0.5}
		collapsed={!frame.current.open}
		bind:ratio={
			() => 1 - frame.current.side,
			(ratio) => (frame.current = { ...frame.current, side: 1 - ratio })
		}
	>
		{#snippet a()}
			<!-- what is read, as a sheet in the frame: as far from the window's edge as the others, -->
			<!-- and half a gap from what is beside it, where there is something -->
			<div
				bind:clientWidth={columnWidth}
				class={[
					'mb-2 ml-2 flex min-h-0 flex-1 flex-col sheet',
					frame.current.open ? 'mr-1' : 'mr-2'
				]}
			>
				<Panes
					layout={main}
					onchange={(next) => arrange({ main: next })}
					{tab}
					{window}
					{tools}
					{closable}
					accepts={movable}
					onreceive={receive('main')}
					ondoubleclick={demote}
					newTab={workspace.archivedAt ? undefined : newConversation}
					newLabel="New conversation"
					newIcon="icon-[lucide--message-square-plus]"
				/>
			</div>
		{/snippet}
		{#snippet b()}
			{#if workspace.worktree}
				{#snippet foldButton(area: 'side' | 'dock')}
					{@const folded = frame.current.fold === area}
					<Button
						variant="ghost"
						size="sm"
						icon="icon-[lucide--chevron-right] transition-transform duration-180 ease-out motion-reduce:transition-none"
						class="aria-expanded:*:rotate-90"
						aria-expanded={!folded}
						label={folded ? 'Unfold' : 'Fold'}
						onclick={() => toggleFold(area)}
					/>
				{/snippet}
				<!-- each a sheet of its own, like the conversation: their shapes are what parts them -->
				<Split
					dir="column"
					bare
					min={[120, 120]}
					fold={frame.current.fold === 'side' ? 'a' : frame.current.fold === 'dock' ? 'b' : null}
					bind:ratio={
						() => frame.current.changes,
						(changes) => (frame.current = { ...frame.current, changes })
					}
				>
					{#snippet a()}
						<!-- what the workspace has done: its changes, and what they mean for the next releases -->
						<div
							class={[
								'mr-2 mb-1 ml-1 flex min-h-0 flex-1 flex-col sheet-quiet',
								frame.current.fold === 'side' && 'overflow-hidden'
							]}
						>
							<Panes
								layout={layouts.side}
								onchange={(next) => arrange({ side: next })}
								{tab}
								{window}
								{tools}
								{closable}
								accepts={movable}
								onreceive={receive('side')}
								ondoubleclick={promote}
								splits={false}
							>
								{#snippet lead()}{@render foldButton('side')}{/snippet}
								{#snippet actions()}
									{#if exists(SCRATCHPAD)}
										<Button
											variant="ghost"
											size="sm"
											icon={SCRATCHPAD_ICON}
											label="Open scratchpad"
											onclick={() => showTab(SCRATCHPAD)}
										/>
									{/if}
								{/snippet}
							</Panes>
						</div>
					{/snippet}
					{#snippet b()}
						<div
							class={[
								'mt-1 mr-2 mb-2 ml-1 flex min-h-0 flex-1 flex-col sheet-quiet',
								frame.current.fold === 'dock' && 'overflow-hidden'
							]}
						>
							<Panes
								layout={dock}
								onchange={(next) => arrange({ dock: next })}
								{tab}
								{window}
								{tools}
								{closable}
								accepts={movable}
								onreceive={receive('dock')}
								ondoubleclick={promote}
								splits={false}
								newTab={workspace.archivedAt ? undefined : newTerminal}
								newLabel="New terminal"
								newIcon="icon-[lucide--square-terminal]"
							>
								{#snippet lead()}{@render foldButton('dock')}{/snippet}
								{#snippet empty()}
									{#if terminalsOpen && !configPending && !runnable}
										<TaskHint ask={askForTasks} />
									{/if}
								{/snippet}
							</Panes>
						</div>
					{/snippet}
				</Split>
			{:else}
				<p class="p-5 text-sm text-muted">
					Changes and terminals appear once the workspace's worktree is ready.
				</p>
			{/if}
		{/snippet}
	</Split>
</main>

<!-- Before running commands nobody has agreed to yet (see `agreed`). -->
<Dialog
	bind:open={() => asking !== null, (open) => !open && (asking = null)}
	label="Run {asking?.jobs.length === 1 ? 'this command' : 'these commands'}?"
	class="max-w-lg"
>
	<div class="space-y-4 p-6">
		<p class="heading">Run {asking?.jobs.length === 1 ? 'this command' : 'these commands'}?</p>
		<ul class="space-y-2">
			{#each asking?.jobs ?? [] as job (job.name)}
				<li class="space-y-1">
					{#if (asking?.jobs.length ?? 0) > 1 || job.name !== 'run' || job.label}
						<p class="label">
							{job.name === 'teardown'
								? 'teardown, when the workspace is archived'
								: (job.label ?? job.name)}
						</p>
					{/if}
					<pre
						class="rounded-control bg-sunken p-3 code-dense break-all whitespace-pre-wrap">{job.command}</pre>
				</li>
			{/each}
		</ul>
		<p class="text-sm text-muted">
			From the repository's <span class="code-dense">{config?.file ?? CONFIG_FILE}</span>, a file
			the agent can change. They run in your own shell, with everything you are allowed to do. You
			are asked once per command and repository.
		</p>
		<div class="dialog-actions">
			<Button variant="soft" onclick={() => (asking = null)}>Cancel</Button>
			<Button variant="primary" onclick={agree}>Run</Button>
		</div>
	</div>
</Dialog>

<CommandPalette
	bind:open={palette}
	label="Go to or do in this workspace"
	placeholder="Conversations, terminals, tasks, files…"
	items={commandList}
/>

<PortConflictDialog
	conflict={blocked?.workspaceId === id ? blocked.conflict : null}
	cancel={() => (blocked = null)}
	retry={() => {
		const request = blocked;
		blocked = null;
		if (request?.workspaceId === id) request.retry();
	}}
/>
