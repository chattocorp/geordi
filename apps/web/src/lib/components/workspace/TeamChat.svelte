<script lang="ts">
	import { INVITEE } from '#lib/team-invite.ts';
	import { sidebarCommand, fileCommands } from './commands.ts';
	import { pressed } from '@geordi/ui/keys';
	import CommandPalette from '#lib/ui/CommandPalette.svelte';
	import { runShortcut, type Command } from '#lib/commands.ts';
	import { teamCheckoutCommands, scopedCommands } from './team-commands.ts';
	import { subagents } from '#lib/transcript.ts';
	import { addedNoteCount } from '#lib/release-notes.ts';
	import { resolve } from '$app/paths';
	import { fileLinks, setTeamFiles, type Navigation } from './file-links.svelte.ts';
	import { setChangedFiles, type ChangedFiles } from '#lib/changedFiles.ts';
	import type { TurnChanges } from '#lib/transcript.ts';
	import { fileTools } from './window-tools.svelte.ts';
	import WindowTools from './WindowTools.svelte';
	import SourceWindow from './SourceWindow.svelte';
	import TurnWindow from './TurnWindow.svelte';
	import Terminal from './Terminal.svelte';
	import TeamRun, { type TeamExecution } from './TeamRun.svelte';
	import { newShellName, terminalTab, terminalOf } from './terminal-tabs.ts';
	import { jobOf } from './task-runner.svelte.ts';
	import { problemOf } from '#lib/problem.ts';
	import JobMark from '@geordi/ui/JobMark.svelte';
	import { MediaQuery, SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { persisted } from '@geordi/ui/persisted';
	import { teamPullKey, teamPullRef } from '#lib/review.ts';
	import { workLinks } from '#lib/workspace-links.ts';
	import { webUrl } from '#lib/url.ts';
	import type { TeamReference } from '#lib/server/workspace-projection.ts';
	import ForwardedQuestions from './ForwardedQuestions.svelte';
	import ConversationSupervisor from './ConversationSupervisor.svelte';
	import TeamComposer from './TeamComposer.svelte';
	import { tick, type ComponentProps, untrack, type Snippet } from 'svelte';
	import { signInStep } from '#lib/codex-login.ts';
	import { retryOf } from '@geordi/ui/actions';
	import Button from '@geordi/ui/Button.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import TurnNotice from './TurnNotice.svelte';
	import { archiveProblems } from './archive.svelte.ts';
	import TitleBar from '@geordi/ui/TitleBar.svelte';
	import TeamHeading from './TeamHeading.svelte';
	import Panes from '#lib/ui/Panes.svelte';
	import {
		add,
		close,
		groupsOf,
		insert,
		open,
		prune,
		singleGroup,
		tabsOf,
		type Group,
		type Layout,
		type Zone
	} from '#lib/layout.ts';
	import QuestionLink from '@geordi/ui/QuestionLink.svelte';
	import type { CodexLogin, RepoSection, TurnUsage } from '@geordi/protocol';
	import DiffViewedButton from './DiffViewedButton.svelte';
	import TeamReview from './TeamReview.svelte';
	import ReviewDiff from './ReviewDiff.svelte';
	import type { LoadPull } from './comparison.ts';
	import { teamComparisons, type WatchChanges } from './team-comparisons.svelte.ts';
	import type { DiffScope, LoadDiff } from './DiffWindow.svelte';
	import {
		activityQuery,
		workDestination,
		keyOf,
		groupWork,
		matches,
		referenceFor,
		resolveReference,
		pullLabel,
		scopeTitle,
		type LoadThread,
		sessionId,
		teamRoster,
		type Chat,
		type Member,
		type Pull,
		type TeamItem
	} from './team-work.ts';
	import { createTeamDraft, type TeamDraft, type Send } from './team-draft.svelte.ts';
	import Split from '#lib/ui/Split.svelte';
	import type { Feedback } from './team-feedback.ts';
	import { commentToShow } from '#lib/review-draft.svelte.ts';
	import TeamOutline from './TeamOutline.svelte';
	import TeamActions from './TeamActions.svelte';
	import TeamWork from './TeamWork.svelte';
	import { conversationCopy, tabCopy } from './conversation-copy.svelte.ts';
	import { copyTeam } from './team-conversation.ts';
	import { conversationSnapshots } from './conversation-snapshots.ts';
	import SnapshotWindow from './SnapshotWindow.svelte';
	import MessageCopy from '@geordi/ui/MessageCopy.svelte';
	import { previewConversations } from '@geordi/ui/pills';
	import TeamOverlay from './TeamOverlay.svelte';
	import { withActivity, type Activity, type ActivityView } from './activity-location.ts';
	import TeamThread, { type ThreadTarget, type WatchThread } from './TeamThread.svelte';
	import TeamMessages from './TeamMessages.svelte';
	import Scratchpad from './Scratchpad.svelte';
	const SIDE_LABELS = {
		work: 'Work',
		outline: 'Outline',
		changes: 'Changes',
		scratchpad: 'Scratchpad'
	};
	/** Where these open unless moved: the sidebar. */
	const SIDE_TABS = new Set(Object.keys(SIDE_LABELS));
	const SIDE = singleGroup(['work'], { id: 'side' });
	let {
		id,
		title,
		prompt,
		repoId,
		repos,
		chat,
		workspace,
		usage = workspace?.workspaceTokenUsage,
		workflowIgnored = workspace?.git?.config?.workflowIgnored,
		transcript = workspace?.transcript,
		management = [],
		retrySession,
		codexLogin,
		onstoptask,
		navigation,
		execution,
		controls,
		harnesses,
		presets = workspace?.git?.config?.presets,
		removeMember,
		leadSuggestion,
		loadPull,
		loadThread,
		sections,
		loadDiff,
		loadContext,
		watchChanges,
		watchPullActions,
		saveTodo,
		continuePull,
		archivePull,
		archiveTree,
		restoreTree,
		files,
		paths,
		send,
		onanswer,
		agentPane,
		navigateActivity,
		navigateChanges,
		workSearch = '',
		alongside,
		threadActions,
		watchThread,
		agentMarkdown,
		revealConversation,
		scratchpad
	}: {
		id: string;
		title: string;
		prompt?: string;
		repoId: string;
		repos?: { id: string; name: string }[];
		chat: Chat;
		workflowIgnored?: boolean;
		usage?: TurnUsage;
		workspace?: ComponentProps<typeof TeamMessages>['workspace'];
		transcript?: ComponentProps<typeof TeamMessages>['transcript'];
		management?: Command[];
		retrySession?: (id: string, prompt: string) => Promise<unknown>;
		/** Signing in to Codex anew, for the agents that wait for it (FDR-030). */
		codexLogin?: {
			readonly current: CodexLogin | null | undefined;
			start: (session: string) => Promise<unknown>;
			cancel: (id: string) => Promise<unknown>;
		};
		onstoptask?: ComponentProps<typeof TeamMessages>['onstoptask'];
		navigation?: Navigation;
		execution?: TeamExecution;
		controls?: ComponentProps<typeof TeamComposer>['controls'];
		presets?: ComponentProps<typeof TeamComposer>['presets'];
		harnesses?: ComponentProps<typeof TeamComposer>['harnesses'];
		removeMember?: (member: string) => Promise<unknown>;
		leadSuggestion?: string | null;
		loadPull: LoadPull;
		loadThread: LoadThread;
		sections?: RepoSection[];
		loadDiff: LoadDiff;
		loadContext?: ComponentProps<typeof ReviewDiff>['loadContext'];
		watchPullActions?: ComponentProps<typeof TeamActions>['watchPullActions'];
		saveTodo?: ComponentProps<typeof TeamOutline>['saveTodo'];
		continuePull?: ComponentProps<typeof TeamActions>['continuePull'];
		archivePull?: ComponentProps<typeof TeamActions>['archivePull'];
		archiveTree?: ComponentProps<typeof TeamActions>['archiveTree'];
		restoreTree?: ComponentProps<typeof TeamActions>['restoreTree'];
		watchChanges: WatchChanges;
		threadActions?: ComponentProps<typeof TeamThread>['actions'];
		watchThread?: WatchThread;
		alongside?: Snippet;
		workSearch?: string;
		navigateChanges?: (tree?: string) => void;
		/** Puts what is open over the chat in the address: a step of its own, or in place. */
		navigateActivity?: (activity?: Activity, replace?: boolean) => void;
		agentPane?: Snippet<
			[
				Member,
				(key: string) => boolean,
				ThreadTarget | undefined,
				((command: string) => void) | undefined
			]
		>;
		agentMarkdown?: () => string | null;
		revealConversation?: () => void;
		/** The lead's scratchpad, the team's notes (FDR-021): `null` text while there is no file. */
		scratchpad?: { text: string | null; save: (text: string) => Promise<unknown> };
		files?: ComponentProps<typeof TeamComposer>['files'];
		paths?: ComponentProps<typeof TeamComposer>['paths'];
		send: Send;
		onanswer: NonNullable<ComponentProps<typeof TeamMessages>['onanswer']>;
	} = $props();
	const repoNames = $derived(new Map(repos?.map((repo) => [repo.id, repo.name])));
	const repoName = $derived(repoNames.get(repoId) ?? repoId);
	let composer = $state<TeamComposer>();
	function focusComposer() {
		dismissActivity();
		showWork = false;
		// A terminal can hide the composer while a diff stays open in another pane.
		if (!composer) selectTab('chat');
		void tick().then(() => composer?.focus());
	}
	const draft: TeamDraft = createTeamDraft(
		untrack(() => id),
		() => chat,
		() => (diffVisible && item && ('number' in item || item.branch) ? { item, scope, local } : {}),
		focusComposer
	);
	const pending = $derived(draft.pending);
	let feed = $state<TeamMessages>();
	let actions = $state<TeamActions>();
	let outlinePane = $state<TeamOutline>();
	let workPane = $state<TeamWork>();
	let showWork = $state(false);
	type Arrangement = {
		main: Layout;
		/** The sidebar: Work, and what was put beside or below it. */
		side?: Layout;
		review?: TeamReference;
		diff?: { path?: string };
	};
	const arrangement = persisted<Arrangement>(`geordi:team-layout:${untrack(() => id)}`, {
		main: singleGroup(['chat'], { id: 'main' })
	});
	const saved = $derived(arrangement.current);
	// Remember only the reference in this browser. Keep following a checkout picked here
	// even if its branch changes while we are looking at it.
	let picked = $state<TeamItem | undefined>(draft.initialItem);
	const opened = $derived(
		saved.diff &&
			saved.review &&
			(picked && matches(picked, saved.review) ? picked : resolveReference(chat, saved.review))
	);
	const scope = $derived(
		saved.review && 'worktree' in saved.review ? saved.review.scope : undefined
	);
	const diff = $derived(opened ? saved.diff : undefined);
	type View = ActivityView & { fromChat?: boolean };
	let expanded = $state(false);
	function dismissActivity() {
		if (!overlay) return;
		overlay = undefined;
		expanded = false;
		navigateActivity?.();
	}
	function toggleActivity() {
		expanded = !expanded;
		navigateActivity?.(activity, true);
	}
	let overlay = $state<{ view: View; trigger: HTMLElement | null; fromWork: boolean }>();
	const selection = $derived(overlay?.view);
	const activity = $derived(selection && { ...selection, expanded });
	const assignment = $derived(
		selection && 'input' in selection
			? chat.threads?.find((t) => t.input === selection.input)
			: undefined
	);
	const inspectedId = $derived(
		selection && 'session' in selection ? selection.session : assignment?.session
	);
	const roster = $derived(teamRoster(chat));
	const { members, sessions } = $derived(roster);
	const inspected = $derived(inspectedId ? sessions.get(inspectedId) : undefined);
	const owners = $derived(roster.owners);
	let runs = $state<Record<string, TeamRun | undefined>>({});
	const starting = new SvelteMap<string, Promise<unknown>>();
	const closing = new SvelteSet<string>();
	let focusTerminal = $state<string>();
	let workflowDismissed = $state(false);
	let runProblem = $state<string | null>(null);
	function report(message: string | null) {
		runProblem = message;
	}

	const retrying = new SvelteSet<string>();
	async function retry(key: string, prompt: string) {
		if (!retrySession || retrying.has(key)) return;
		retrying.add(key);
		report(null);
		try {
			await retrySession(key, prompt);
		} catch (error) {
			report(problemOf(error, 'Could not retry this turn.'));
		} finally {
			retrying.delete(key);
		}
	}

	// A browser can reconnect to the forge before the daemon reports its shells.
	function terminalNames(workspaceId: string) {
		const live = runs[workspaceId]?.live;
		return !live?.error && live?.current?.terminalsReady ? live.current.terminals : undefined;
	}

	const { wrapLines, toolsIn, windowTools } = fileTools();
	const { snapshots, showSnapshot } = conversationSnapshots(selectTab);
	let threadPane = $state<TeamThread>();
	const chatCopy = conversationCopy(() => copyTeam(title, id, transcript ?? [], chat, roster));
	const overlayCopy = conversationCopy(
		() => (assignment ? (threadPane?.markdown() ?? null) : (agentMarkdown?.() ?? null)),
		() => (assignment ? 'Copy thread' : 'Copy conversation'),
		() => {
			const thread = assignment;
			if (!thread || !agentPane) return [];
			return [
				{
					label: 'Show full conversation',
					icon: 'icon-[lucide--message-square]',
					onselect: () => openAgent(thread.session, { input: thread.input })
				}
			];
		}
	);
	const sources = new SvelteMap<string, { tree: string; path: string; line?: number }>();
	let turn = $state.raw<TurnChanges & { workspaceId: string; label: string }>();
	const threadPositions = new Map<number, number>();
	// Each session has its own turn numbers, even when it shares files with another.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- cache only, never rendered
	const fileCache = new Map<string, ChangedFiles>();
	const navigationFor = setTeamFiles({
		turn(session, changes) {
			const member = sessions.get(session);
			if (!member) return;
			turn = {
				...changes,
				workspaceId: session,
				label: [member.name, 'Turn ' + changes.number, member.branch].filter(Boolean).join(' · ')
			};
			selectTab('turn');
		},
		links(tree) {
			let known = fileCache.get(tree);
			if (known) return known;
			const source = (path: string, line?: number) => {
				const key = 'source:' + tree + ':' + path;
				sources.set(key, { tree, path, line });
				selectTab(key);
			};
			known = fileLinks(
				tree,
				() => {
					const live = runs[tree]?.live.current;
					return live?.available ? live : {};
				},
				untrack(() => navigation) ?? {
					findPaths: async () => ({ files: [], folders: [] }),
					openFolder: async () => {},
					openPage: async () => {},
					revealFile: async () => {}
				},
				(path) => {
					const item = chat.work.find((item) => item.id === tree);
					if (item && runs[tree]?.live.current?.paths?.includes(path)) showDiff(item, path);
					else source(path);
				},
				source
			);
			fileCache.set(tree, known);
			return known;
		}
	});
	const leadFiles = navigationFor.links(untrack(() => id));
	setChangedFiles(leadFiles);
	function exists(tab: string) {
		if (tab === 'draft') return !!chat.legacy && !!alongside;
		if (tab === 'turn') return !!turn;
		if (snapshots.has(tab) || sources.has(tab)) return true;
		if (tab === 'chat' || tab === 'work' || tab === 'outline') return true;
		if (tab === 'diff' || tab === 'changes') return !!diff;
		if (tab === 'scratchpad') return scratchpadShown;
		const at = terminalOf(tab);
		if (!execution || !at || !owners.some((owner) => owner.worktreeId === at.workspaceId))
			return false;
		const names = terminalNames(at.workspaceId);
		return starting.has(tab) || !names || names.includes(at.terminal);
	}
	const sideSaved = $derived(prune(saved.side ?? SIDE, (tab) => tab !== 'chat' && exists(tab)));
	const main = $derived.by(() => {
		let layout = prune(saved.main, (tab) => tab !== 'work' && exists(tab));
		// A shell opened in another window has no saved position here. Task logs
		// stay closed until requested, even when the task is running.
		for (const { worktreeId } of owners) {
			for (const name of terminalNames(worktreeId) ?? []) {
				if (jobOf(name)) continue;
				const key = terminalTab(worktreeId, name);
				if (!closing.has(key) && !tabsOf(sideSaved).includes(key)) layout = add(layout, key);
			}
		}
		return layout;
	});
	// Work stays in the sidebar. The changes and the notes start beside it.
	const sideLayout = $derived.by(() => {
		let layout = sideSaved;
		const placed = [...tabsOf(main), ...tabsOf(layout)];
		if (!placed.includes('work')) layout = add(layout, 'work', undefined, true);
		const home = groupsOf(layout).find((group) => group.tabs.includes('work'))?.id;
		for (const tab of ['outline', 'changes', 'scratchpad'])
			if (exists(tab) && !placed.includes(tab)) layout = add(layout, tab, home);
		return layout;
	});
	// Forget closed terminals so a later run of the same task cannot reopen a tab.
	$effect(() => {
		const keep = (tab: string) => !terminalOf(tab) || exists(tab);
		const layout = prune(saved.main, keep);
		const side = saved.side && prune(saved.side, keep);
		if (layout !== saved.main || side !== saved.side)
			arrangement.current = { ...saved, main: layout, side };
	});
	$effect(() => {
		for (const key of starting.keys()) {
			const at = terminalOf(key)!;
			if (terminalNames(at.workspaceId)?.includes(at.terminal)) starting.delete(key);
		}
		for (const key of closing) {
			const at = terminalOf(key)!;
			if (terminalNames(at.workspaceId)?.includes(at.terminal) === false) closing.delete(key);
		}
	});
	function showTerminal(workspaceId: string, terminal: string) {
		const key = terminalTab(workspaceId, terminal);
		focusTerminal = key;
		selectTab(key);
	}
	function openShell(workspaceId: string, initialCommand?: string, fresh = false) {
		const state = runs[workspaceId]?.live.current;
		if (!execution || !state?.available || !terminalNames(workspaceId)) return;
		const existing = state.terminals.findLast((name) => !jobOf(name));
		if (existing && !initialCommand && !fresh) return showTerminal(workspaceId, existing);
		const terminal = newShellName();
		const key = terminalTab(workspaceId, terminal);
		report(null);
		const start = execution
			.startTerminal({ workspaceId, terminal, cols: 80, rows: 24, initialCommand })
			.catch((error) => {
				starting.delete(key);
				report(problemOf(error, 'Could not open terminal'));
			});
		starting.set(key, start);
		showTerminal(workspaceId, terminal);
	}
	function shellFor(member?: Member) {
		if (member && !member.archived && runs[member.worktreeId]?.live.current?.available)
			return (command: string) => openShell(member.worktreeId, command);
	}
	type Areas = { main: Layout; side: Layout };
	function changeLayout(area: keyof Areas, next: Layout) {
		commit({ main, side: sideLayout, [area]: next });
	}
	/** A tab dropped here from the other area leaves that one. Chat and Work stay home. */
	function receive(area: keyof Areas) {
		return (tab: string, groupId: string, zone: Zone, before?: string | null) => {
			const areas: Areas = { main, side: sideLayout };
			const from = area === 'main' ? 'side' : 'main';
			commit({
				...areas,
				[from]: close(areas[from], tab),
				[area]: insert(areas[area], tab, groupId, zone, before)
			});
		};
	}
	function closeTab(key: string) {
		commit({ main: close(main, key), side: close(sideLayout, key) });
	}
	function commit(next: Areas) {
		const remaining = [...tabsOf(next.main), ...tabsOf(next.side)];
		if (
			linkedDiff &&
			![...groupsOf(next.main), ...groupsOf(next.side)].some((group) => group.active === 'diff')
		) {
			linkedDiff = false;
			navigateChanges?.();
		}
		for (const group of [...groupsOf(next.main), ...groupsOf(next.side)]) {
			const active = group.active;
			if (active && terminalOf(active) && !panes.some((p) => p.active === active))
				focusTerminal = active;
		}
		for (const key of [...tabsOf(main), ...tabsOf(sideLayout)]) {
			if (!remaining.includes(key)) {
				sources.delete(key);
				snapshots.delete(key);
				if (key === 'turn') turn = undefined;
			}
			if (key === 'scratchpad' && !remaining.includes(key))
				scratchpadTab.current = { ...scratchpadTab.current, open: false };
			const at = terminalOf(key);
			// Task tabs only display output. The task row owns the stop action.
			if (!at || remaining.includes(key) || jobOf(at.terminal)) continue;
			const start = starting.get(key);
			starting.delete(key);
			closing.add(key);
			void Promise.resolve(start)
				.then(() => execution?.closeTerminal(at))
				.catch((error) => {
					closing.delete(key);
					report(problemOf(error, 'Could not close terminal'));
				});
		}
		arrange(next);
	}
	function branchFor(workspaceId: string) {
		const owner = sessions.get(workspaceId);
		const branch =
			runs[workspaceId]?.live.current?.branch || owner?.branch || workspaceId.slice(0, 8);
		const repo = owner?.repoId ? (repoNames.get(owner.repoId) ?? owner.repoId) + ' / ' : '';
		// Keep the distinguishing part of generated branch names visible in narrow tabs.
		const label = branch.replace(/^geordi\/(?=[a-f0-9]{8}(?:-\d+)?$)/, '');
		return { title: repo + branch, label: repo + label };
	}
	const panes = $derived([...groupsOf(main), ...groupsOf(sideLayout)]);
	// Number shells once across both areas, including a new tab before the daemon reports it.
	const terminalTabs = $derived.by(() => {
		const tabs = panes
			.flatMap((pane) => pane.tabs)
			.sort()
			.map(terminalOf)
			.filter((at) => at !== undefined);
		const byTree = Map.groupBy(tabs, (at) => at.workspaceId);
		return new Map(
			Array.from(byTree, ([tree, group]) => {
				const multiple = group.filter((at) => !jobOf(at.terminal)).length > 1;
				let index = 0;
				return [
					tree,
					group.map(({ terminal: name }) => {
						const job = jobOf(name);
						const label = job
							? (runs[tree]?.runner.labelOf(job) ?? job)
							: multiple
								? 'Terminal ' + ++index
								: 'Terminal';
						const key = terminalTab(tree, name);
						return { name, label, active: panes.some((pane) => pane.active === key) };
					})
				] as const;
			})
		);
	});
	const chatPane = $derived(panes.find((pane) => pane.tabs.includes('chat'))!);
	const chatVisible = $derived(chatPane.active === 'chat');
	const diffVisible = $derived(panes.some((pane) => pane.active === 'diff'));
	const outlineVisible = $derived(panes.some((pane) => pane.active === 'outline'));
	const ribbonsVisible = $derived(
		panes.some((pane) =>
			pane.active === 'work' || pane.active === 'outline'
				? groupsOf(main).includes(pane) || (wide.current ? !collapsed : showWork)
				: false
		)
	);
	type Selection = Pick<Arrangement, 'review' | 'diff'>;
	/** Brings a tab to the front where it is, or opens it where it belongs. */
	function reveal(tab: string, selection: Selection = saved) {
		const inSide =
			tabsOf(sideLayout).includes(tab) || (!tabsOf(main).includes(tab) && SIDE_TABS.has(tab));
		const home = groupsOf(sideLayout).find((group) => group.tabs.includes('work'))?.id;
		arrange(
			inSide
				? { main, side: open(sideLayout, tab, home) }
				: { main: open(main, tab), side: sideLayout },
			selection
		);
		return inSide;
	}
	function selectTab(tab: string, selection: Selection = saved) {
		dismissActivity();
		if (tab === 'chat' && chatVisible) {
			focusedTab = 'chat';
			focusedTree = undefined;
			showWork = false;
			return;
		}
		const side = reveal(tab, selection);
		if (side) collapsed = false;
		showWork = side && !wide.current;
		focusedTab = tab;
		focusedTree = undefined;
	}
	function arrange(next: Areas, selection: Selection = saved) {
		// A split can remount the virtual list at a different width.
		const position = feed?.readingPosition();
		if (position) void tick().then(() => feed?.restorePosition(position));
		const tabs = [...tabsOf(next.main), ...tabsOf(next.side)];
		arrangement.current = tabs.includes('diff')
			? { ...next, review: selection.review, diff: selection.diff }
			: next;
	}
	const comparisons = untrack(() =>
		teamComparisons(
			id,
			repoId,
			() => chat,
			() => sections,
			loadPull,
			loadThread,
			watchChanges
		)
	);
	const work = $derived(groupWork(chat, opened, roster));
	// A checkout can move to a new card while its task runner stays mounted.
	function taskSection(tree: string) {
		const key = () =>
			work.cards.find((card) => 'worktreeIds' in card && card.worktreeIds.includes(tree))?.card ??
			tree;
		return comparisons.preferences(key).tasks(tree);
	}
	const review = comparisons.follow(
		() => work.selected,
		() => scope
	);
	const { local } = $derived(review);
	const scrolls = new Map<string, number>();
	const item = $derived(
		work.selected && 'id' in work.selected && local?.branch !== undefined
			? { ...work.selected, branch: local.branch ?? 'Detached HEAD' }
			: work.selected
	);
	const number = $derived(item && 'number' in item ? item.number : undefined);
	const showingChanges = $derived(diffVisible && panes.some((pane) => pane.active === 'changes'));
	let pad = $state<Scratchpad>();
	const scratchpadCopy = tabCopy(() => {
		const file = '.context/scratchpad.md';
		const root = leadFiles.root;
		const text = pad?.markdown() ?? scratchpad?.text;
		return [
			{
				label: 'Copy',
				icon: 'icon-[lucide--copy]',
				disabled: !text,
				onselect: () => {
					if (text) void scratchpadCopy.copy(text);
				}
			},
			{
				label: 'Copy path',
				icon: 'icon-[lucide--link]',
				disabled: !root,
				onselect: () => {
					if (root) void scratchpadCopy.copy(`${root}/${file}`);
				}
			},
			{
				label: 'Open in Finder',
				icon: 'icon-[lucide--folder-open]',
				disabled: scratchpad?.text == null,
				onselect: () => leadFiles.reveal?.(file)
			}
		];
	});
	// The team's notes are its lead's scratchpad (FDR-021). The tab follows the file until
	// the person opens or closes it; something written there while it is closed opens it.
	// `known`: this browser has seen the file, so finding it on a later visit opens nothing.
	const scratchpadTab = persisted<{ open?: boolean; known?: boolean }>(
		untrack(() => `geordi:team-scratchpad:${id}`),
		{}
	);
	const scratchpadShown = $derived(
		!!scratchpad && (scratchpadTab.current.open ?? typeof scratchpad.text === 'string')
	);
	/** The chat, Work, Outline and the changes beside a diff stay; the rest can be closed. */
	const closable = (tab: string) =>
		tab !== 'chat' && tab !== 'work' && tab !== 'outline' && tab !== 'changes';
	function showScratchpad() {
		scratchpadTab.current = { ...scratchpadTab.current, open: true };
		selectTab('scratchpad');
	}
	// What this window wrote comes back from the file, perhaps after the tab closed.
	const written = new SvelteSet<string>();
	function saveScratchpad(text: string) {
		written.add(text);
		return scratchpad!.save(text);
	}
	let lastScratchpad: string | null | undefined;
	$effect(() => {
		const text = scratchpad?.text;
		untrack(() => {
			const before = lastScratchpad;
			lastScratchpad = text;
			if (typeof text !== 'string' || text === before || written.has(text)) return;
			written.clear();
			const { known } = scratchpadTab.current;
			// A new file, or one this browser never saw: an agent may write it before the
			// worktree's first look reaches the page. Otherwise, a change while it is closed.
			const fresh = before === null || (before === undefined && !known);
			if (fresh || (before !== undefined && !scratchpadShown)) {
				scratchpadTab.current = { known: true, open: true };
				reveal('scratchpad');
			} else if (!known) scratchpadTab.current = { ...scratchpadTab.current, known: true };
		});
	});
	function showDiff(next: TeamItem, path?: string, part?: DiffScope) {
		picked = next;
		selectTab('diff', { review: referenceFor(next, part), diff: { path } });
		draft.navigate();
	}
	function showPull(target?: Pull) {
		selectTab('work');
		if (target) workPane?.revealPull(target);
	}
	function revisit(ref: TeamReference, target: TeamItem) {
		if ('number' in target && !ref.path) showPull(target);
		else showDiff(target, ref.path, 'worktree' in ref ? ref.scope : undefined);
	}
	function repositoryPull(id: string, number: string) {
		return resolve('/repos/[id]/[kind=thread]/[number]', { id, kind: 'pulls', number });
	}
	// As in the navigation view, keep progress and check updates from making
	// every message render again. Resolve the current comparison at click time.
	const linkable = $derived(
		JSON.stringify(
			chat.pulls.map(({ number, repoId: other, linkedUrl }) => {
				const key = teamPullKey(number, other);
				const href =
					webUrl(chat.pullDetails[key]?.url ?? linkedUrl) ??
					repositoryPull(other ?? repoId, number);
				return { key, label: pullLabel(number, other), href };
			})
		)
	);
	const links = $derived(
		workLinks(JSON.parse(linkable), (key) => {
			const ref = teamPullRef(key);
			showPull(chat.pulls.find((pull) => matches(pull, ref)));
		})
	);
	// The forge may report the requested PR after the first workspace view.
	// Only a new URL or a change of destination should move the person's focus.
	let linkedDiff = false;
	const destination = $derived(workDestination(chat, id, repoId, workSearch));
	const destinationKey = $derived(
		destination && destination !== 'all' ? keyOf(destination) : destination
	);
	$effect(() => {
		const search = workSearch;
		const key = destinationKey;
		if (!key) {
			if (linkedDiff && !search) untrack(() => selectTab('chat'));
			linkedDiff = false;
			return;
		}
		untrack(() => {
			const target = destination;
			if (!target) return;
			if (target !== 'all' && 'id' in target) {
				linkedDiff = true;
				showDiff(target);
				return;
			}
			linkedDiff = false;
			selectTab('chat');
			selectTab('work');
			if (target !== 'all')
				void tick().then(() => {
					if (workSearch === search) workPane?.revealPull(target, true);
				});
		});
	});
	function openDiff(path?: string) {
		selectTab('diff', { review: saved.review, diff: { path } });
	}
	function showComment(comment: Feedback) {
		commentToShow.id = comment.id;
		if (draft.sameComparison(comment)) openDiff(comment.path);
		else showDiff(comment.item, comment.path, comment.scope);
	}
	let collapsed = $state(false);
	const wide = new MediaQuery('(min-width: 64rem)');
	let width = $state(0);
	const mainTitle = $derived(chatVisible ? 'Team Chat' : diffVisible ? 'Diff' : 'Terminal');
	const sideTitle = $derived(
		SIDE_LABELS[groupsOf(sideLayout)[0]?.active as keyof typeof SIDE_LABELS] ?? 'Work'
	);
	const splits = persisted<{ team?: number }>('geordi:team-splits', {});
	// Keep the initial sidebar at 352px plus its half of the gap until resized.
	const share = $derived(splits.current.team ?? (width ? 1 - 356 / width : 0.7));
	function showActivity(view: View, trigger?: HTMLElement) {
		focusedTree = undefined;
		focusedTab = 'chat';
		// The same session may be showing a nested conversation.
		if ('session' in view && !assignment && view.session === inspectedId) revealConversation?.();
		const focused = document.activeElement;
		overlay = {
			view,
			trigger: trigger ?? overlay?.trigger ?? (focused instanceof HTMLElement ? focused : null),
			fromWork: trigger ? showWork : (overlay?.fromWork ?? showWork)
		};
		navigateActivity?.(activity);
		showWork = false;
	}
	function closeActivity() {
		focusedTree = undefined;
		focusedTab = 'chat';
		const previous = overlay;
		dismissActivity();
		if (previous?.fromWork && !wide.current) showWork = true;
		void tick().then(() => previous?.trigger?.focus({ preventScroll: true }));
	}
	function openAgent(key: string, target?: ThreadTarget, trigger?: HTMLElement) {
		if (!agentPane || !sessions.has(key)) return false;
		if (chat.legacy && key === id && !target) return visitAgent(key, trigger);
		showActivity({ session: key, target }, trigger);
		return true;
	}
	function visitAgent(key: string, trigger?: HTMLElement): boolean {
		if (key === id) {
			selectTab('chat');
			return true;
		}
		// Each session lists its active delivery last, including resumed assignments.
		// Pin that delivery so new work cannot redirect an open reply.
		const thread = chat.threads?.findLast((t) => t.session === key);
		if (!thread) return openAgent(key, undefined, trigger);
		showActivity({ input: thread.input }, trigger);
		return true;
	}
	function inspect(event: MouseEvent, key: string) {
		if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		const trigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
		if (visitAgent(key, trigger)) event.preventDefault();
	}
	const waiting = $derived.by(() => {
		if (chat.legacy) {
			const request = transcript?.find(
				(item) =>
					item.kind === 'question' &&
					item.open &&
					item.route !== 'parent' &&
					item.blocking !== false
			);
			return request?.kind === 'question' ? { request, workspaceId: id, seq: 0 } : undefined;
		}
		return chat.questions?.find(({ request }) => request.open && request.blocking !== false);
	});
	let questionTarget = $state<ComponentProps<typeof TeamMessages>['questionTarget']>();
	/** Follows the address: a link, or a step through the browser's history. */
	export function syncActivity(next?: Activity) {
		if (!next) {
			if (overlay) closeActivity();
			return;
		}
		if (withActivity('', activity) === withActivity('', next)) return;
		if ('session' in next && (!sessions.has(next.session) || !agentPane)) return;
		if (tabsOf(main).includes('draft') || tabsOf(sideLayout).includes('draft')) closeTab('draft');
		if (chat.legacy && 'session' in next && next.session === id && !next.target) {
			selectTab('chat');
			return;
		}
		const { expanded: full, ...view } = next;
		expanded = full;
		showActivity(view);
	}
	export function revealQuestion() {
		if (chat.legacy && !waiting) {
			const aide = workspace?.aides.find((a) => a.asking);
			if (aide) {
				visitAgent(aide.id);
				return;
			}
		}
		selectTab('chat');
		if (!waiting) return;
		questionTarget = {
			seq: waiting.seq,
			lead: waiting.workspaceId === id ? waiting.request.id : undefined,
			done() {
				questionTarget = undefined;
			}
		};
	}
	function ping(key: string) {
		composer?.ping(key);
		focusComposer();
	}
	let palette = $state(false);
	let choose = $state<'terminal' | 'runDefault'>();
	let focusedTab = $state('chat');
	let focusedTree = $state<string>();
	function trackFocus(event: Event) {
		if (!(event.target instanceof Element)) return;
		const el =
			event.target.closest<HTMLElement>('dialog[data-checkout]') ??
			event.target.closest<HTMLElement>('[data-checkout],[data-pane]');
		if (!el) return;
		focusedTree = el.dataset.checkout;
		focusedTab = el.dataset.pane ?? 'work';
	}
	function context() {
		if (focusedTree !== undefined) return focusedTree;
		if (inspected && focusedTab === 'chat') return inspected.worktreeId;

		if (focusedTab === 'work') return '';
		if (focusedTab === 'diff' || focusedTab === 'changes')
			return (item && ('id' in item ? item.id : item.worktreeId)) || '';
		if (focusedTab === 'turn') return turn && sessions.get(turn.workspaceId)?.worktreeId;
		return terminalOf(focusedTab)?.workspaceId ?? sources.get(focusedTab)?.tree ?? id;
	}
	const sideCommand = $derived(
		sidebarCommand(wide.current ? !collapsed : showWork, () => {
			if (wide.current) collapsed = !collapsed;
			else showWork = !showWork;
		})
	);
	async function askForTasks(tree: string, text: string) {
		const owner = sessions.get(tree);
		const branch = runs[tree]?.live.current?.branch;
		if (!owner || !branch) throw new Error('Checkout unavailable. Try again when it is ready.');
		await send(text, [owner.id], {
			...(tree === id && { queue: true }),
			reference: { worktree: tree, branch }
		});
		selectTab('chat');
		await tick();
		feed?.toLatest();
	}
	function revealSection(tree: string, section: 'tasks' | 'release') {
		const card = work.cards.find((c) => 'worktreeIds' in c && c.worktreeIds.includes(tree));
		if (!card) return;
		comparisons.preferences(() => card.card)[section](tree).current = true;
		selectTab('work');
		focusedTree = tree;
		workPane?.revealCard(card.card);
	}
	function checkout(tree: string) {
		const run = runs[tree];
		if (!run) return [];
		const active = panes
			.map((p) => terminalOf(p.active ?? ''))
			.find((t) => t?.workspaceId === tree && !jobOf(t.terminal));
		return teamCheckoutCommands(tree, run, active?.terminal, openShell, showTerminal, () =>
			revealSection(tree, 'tasks')
		);
	}
	function keyboard(event: KeyboardEvent) {
		if (event.defaultPrevented || (!palette && document.querySelector('dialog:modal'))) return;
		if (pressed(event, 'palette')) {
			if (!event.repeat) {
				choose = undefined;
				palette = !palette;
			}
		} else if (palette) return;
		else if (pressed(event, 'toggleSide')) runShortcut(event, [sideCommand]);
		else {
			const action = pressed(event, 'terminal')
				? 'terminal'
				: pressed(event, 'runDefault')
					? 'runDefault'
					: undefined;
			if (!action) return;
			const tree = context();
			if (tree) {
				if (!runShortcut(event, checkout(tree))) return;
			} else if (!event.repeat) {
				choose = action;
				palette = true;
			}
		}
		event.preventDefault();
		event.stopPropagation();
	}
	function checkoutLabel(tree: string) {
		const branch = branchFor(tree).title;
		return owners.some((o) => o.worktreeId !== tree && branchFor(o.worktreeId).title === branch)
			? sessions.get(tree)?.name + ' · ' + branch
			: branch;
	}
	const commands = $derived.by(() => {
		const current = context();
		const result: Command[] = [];
		const ordered = owners.toSorted(
			(a, b) => Number(b.worktreeId === current) - Number(a.worktreeId === current)
		);
		for (const owner of ordered) {
			const tree = owner.worktreeId;
			const run = runs[tree];
			const live = run?.live.current;
			const detail = checkoutLabel(tree);
			const words = [
				...Array.from(sessions.values())
					.filter((m) => m.worktreeId === tree)
					.map((m) => m.name),
				repoNames.get(owner.repoId ?? repoId) ?? repoName,
				...chat.pulls
					.filter((p) => p.worktreeId === tree || work.forItem(p).worktreeIds.includes(tree))
					.map((p) => '#' + p.number)
			].join(' ');
			const list = checkout(tree);
			if (choose) {
				const match = list.find((c) => c.shortcut === choose);
				if (match)
					result.push({
						...match,
						id: tree,
						detail,
						keywords: words,
						shortcut: undefined,
						unlisted: false
					});
				continue;
			}
			const add = (cmd: Command) => list.push(cmd);
			const release = live?.release;
			if (release && (release.problem || release.ask || addedNoteCount(release.packages)))
				add({
					group: 'Windows',
					id: 'notes',
					label: 'Release notes',
					icon: 'icon-[lucide--package]',
					run: () => revealSection(tree, 'release')
				});
			if (live?.available && run?.runner.config)
				add({
					group: 'Windows',
					id: 'tasks',
					label: 'Tasks',
					icon: 'icon-[lucide--play]',
					run: () => revealSection(tree, 'tasks')
				});
			const local = chat.work.find((t) => t.id === tree);
			if (local && live?.available) {
				list.push(...fileCommands(live.paths ?? [], (path) => showDiff(local, path)));
				if (local.files)
					add({
						group: 'Windows',
						id: 'combined',
						label: 'Combined diff',
						icon: 'icon-[lucide--files]',
						run: () => showDiff(local)
					});
			}
			for (const [tab, source] of sources)
				if (source.tree === tree)
					add({ group: 'Windows', id: tab, label: source.path, run: () => selectTab(tab) });
			result.push(...scopedCommands(list, tree, detail, words, current === tree));
		}
		if (choose) return result;
		const conversations: Command[] = [
			{
				group: 'Conversations',
				id: 'chat',
				label: 'Team Chat',
				icon: 'icon-[lucide--messages-square]',
				run: () => {
					selectTab('chat');
					focusComposer();
				}
			}
		];
		const copy = palette && (inspected ? overlayCopy : chatCopy).command();
		if (copy && !copy.disabled)
			conversations.push({
				group: 'Conversations',
				id: 'copy-conversation',
				label: copy.label,
				detail: inspected?.name ?? 'Team Chat',
				icon: 'icon-[lucide--copy]',
				run: copy.onselect
			});
		for (const [tab, snapshot] of snapshots)
			result.push({
				group: 'Windows',
				id: tab,
				label: snapshot.title,
				detail: snapshot.count,
				run: () => selectTab(tab)
			});
		for (const [key, m] of [...sessions].sort(
			([, a], [, b]) => Number(b.worktreeId === current) - Number(a.worktreeId === current)
		)) {
			const detail = roster.sessionLabel({
				...m,
				branch: runs[m.worktreeId]?.live.current?.branch ?? m.branch
			});
			const location = branchFor(m.worktreeId).title;
			const keywords = [
				m.title,
				location,
				m.agent,
				m.description,
				roster.sessionLabel(m),
				repoNames.get(m.repoId ?? repoId) ?? repoName
			].join(' ');
			if (agentPane)
				conversations.push({
					group: 'Conversations',
					id: 'agent:' + key,
					label: m.name,
					detail: m.repoId ? location : detail,
					icon: 'icon-[lucide--message-square]',
					keywords,
					run: () => openAgent(key)
				});
			const failed = !m.archived && m.status === 'idle' && m.lastTurn === 'failed';
			const signIn = failed && codexLogin && signInStep(m.needsCodexLogin, codexLogin.current);
			if (codexLogin && signIn && signIn.step === 'sign-in' && !retrying.has(key))
				result.push({
					group: 'Next steps',
					id: 'sign-in:' + key,
					label: signIn.hardwareKey ? 'Sign in to Codex again' : 'Sign in to Codex',
					icon: signIn.hardwareKey ? 'icon-[lucide--key-round]' : 'icon-[lucide--log-in]',
					detail: m.name + ' · ' + detail,
					run: async () => {
						report(null);
						try {
							await codexLogin.start(key);
						} catch (error) {
							report(problemOf(error, 'Could not start signing in to Codex.'));
						}
					}
				});
			// while the login is open in the browser, there is nothing to retry yet
			if (retrySession && failed && !(signIn && signIn.step === 'waiting') && !retrying.has(key))
				result.push({
					group: 'Next steps',
					id: 'retry:' + key,
					label: retryOf(m).label,
					icon: retryOf(m).icon,
					detail: m.name + ' · ' + detail,
					run: () => retry(key, retryOf(m).prompt)
				});
			const owner = m.worktreeId === id ? workspace : runs[m.worktreeId]?.conversations?.current;
			const history =
				owner?.id === key ? owner.transcript : owner?.aides.find((a) => a.id === key)?.transcript;
			if (agentPane && history)
				for (const { child } of subagents(history))
					conversations.push({
						group: 'Conversations',
						id: JSON.stringify([key, child.id]),
						label: child.title || 'Subagent',
						detail: m.name + ' · ' + detail,
						keywords,
						run: () => openAgent(key, { child: child.id })
					});
		}
		if (chat.legacy && alongside)
			conversations.push({
				group: 'Conversations',
				id: 'draft',
				label: 'New conversation',
				icon: 'icon-[lucide--plus]',
				run: () => selectTab('draft')
			});
		else if (harnesses?.length && !draft.data.invite && !pending)
			conversations.push({
				group: 'Conversations',
				id: 'invite',
				label: 'Add agent…',
				keywords: 'New conversation',
				icon: 'icon-[lucide--user-plus]',
				run: () => {
					selectTab('chat');
					void tick().then(() => composer?.ping(INVITEE));
				}
			});
		result.push(
			sideCommand,
			{ group: 'Windows', id: 'outline', label: 'Outline', run: () => selectTab('outline') },
			{
				group: 'Windows',
				id: 'work',
				label: 'Work',
				run: () => selectTab('work')
			}
		);
		if (scratchpad)
			result.push({ group: 'Windows', id: 'scratchpad', label: 'Scratchpad', run: showScratchpad });
		if (turn)
			result.push({
				group: 'Windows',
				id: 'turn',
				label: turn.label,
				run: () => selectTab('turn')
			});
		for (const entry of work.cards.toSorted(
			(a, b) =>
				Number('worktreeIds' in b && !!current && b.worktreeIds.includes(current)) -
				Number('worktreeIds' in a && !!current && a.worktreeIds.includes(current))
		)) {
			if (!('item' in entry)) continue;
			const { item: target, card } = entry;
			const pull = 'number' in target ? target : undefined;
			const tree = entry.worktreeIds.length === 1 ? entry.worktreeIds[0] : undefined;
			const detail = [
				pull && '#' + pull.number,
				tree ? checkoutLabel(tree) : (repoNames.get(target.repoId ?? repoId) ?? repoName)
			]
				.filter(Boolean)
				.join(' · ');
			const keywords = target.title + ' ' + (repoNames.get(target.repoId ?? repoId) ?? repoName);
			const add = (command: Command) =>
				result.push({
					...command,
					id: JSON.stringify(['card', card, command.id]),
					detail,
					keywords
				});
			if (pull) {
				add({
					group: 'Windows',
					id: 'pr',
					label: 'Pull request #' + pull.number,
					run: () => {
						showPull(pull);
						focusedTree = tree;
					}
				});
				if (pull.stats?.files !== 0)
					add({ group: 'Windows', id: 'diff', label: 'Combined diff', run: () => showDiff(pull) });
			}
			if ('id' in target ? target.files : target.stats?.files !== 0)
				add({
					group: 'Windows',
					id: 'changes',
					label: 'Changes',
					run: () => {
						selectTab('work');
						focusedTree = tree;
						comparisons.preferences(() => card).changes.current = true;
						workPane?.revealCard(card);
					}
				});
			for (const action of actions?.steps(entry) ?? [])
				add({
					group: 'Next steps',
					id: action.id,
					label: action.label,
					icon: action.icon,
					run: () => {
						selectTab('work');
						focusedTree = tree;
						workPane?.revealCard(card);
						void action.run();
					}
				});
		}
		return [...conversations, ...result, ...management].sort((a, b) =>
			a.group === b.group ? 0 : groups.indexOf(a.group) - groups.indexOf(b.group)
		);
	});
	const groups = [
		'Conversations',
		'Terminals',
		'Tasks',
		'Windows',
		'Changed files',
		'Next steps',
		'Workspace'
	];
</script>

{#snippet repositoryLink(pull: Pull)}
	<Button
		variant="ghost"
		size="sm"
		icon="icon-[lucide--external-link]"
		label={'Open #' + pull.number + ' in repository'}
		href={repositoryPull(pull.repoId ?? repoId, pull.number)}
	/>
{/snippet}

{#snippet paneTab(key: string)}
	{@const at = terminalOf(key)}
	{@const source = sources.get(key)}
	{@const snapshot = snapshots.get(key)}
	{#if key === 'draft'}<span class="icon-[lucide--message-square] size-4"></span>New conversation
	{:else if snapshot}<span class="icon-[lucide--messages-square] size-4 shrink-0"></span><span
			class="truncate"
			title={snapshot.title}
		>
			{snapshot.title}
		</span>
	{:else if source}
		<span class="icon-[lucide--file-text] size-4 shrink-0"></span><span
			class="truncate"
			title={source.path}
		>
			{source.path.split('/').at(-1)}
		</span>
		{#if owners.length > 1}<span class="truncate code-dense text-muted">
				{branchFor(source.tree).label}
			</span>{/if}
	{:else if key === 'turn'}<span class="icon-[lucide--file-diff] size-4 shrink-0"></span>Turn
		changes
	{:else if at}
		{@const job = jobOf(at.terminal)}
		{@const checkout = runs[at.workspaceId]}
		{@const branch = branchFor(at.workspaceId)}
		{#if job && checkout}
			<JobMark
				state={checkout.runner.jobState(job)}
				listens={!!checkout.runner.tasks.find((t) => t.name === job)?.ports.length}
			/>
			<span class="truncate" title={checkout.runner.labelOf(job)}>
				{checkout.runner.labelOf(job)}
			</span>
		{:else}
			<span class="icon-[lucide--square-terminal] size-3.5 shrink-0"></span>
			{terminalTabs.get(at.workspaceId)?.find((t) => t.name === at.terminal)?.label ?? 'Terminal'}
		{/if}
		<span class="truncate code-dense text-muted" title={branch.title}>
			{branch.label}
		</span>
	{:else if SIDE_TABS.has(key)}
		{#if key === 'work' || key === 'outline'}
			<span
				aria-hidden="true"
				class={[
					'size-4 shrink-0',
					key === 'work' ? 'icon-[lucide--briefcase-business]' : 'icon-[lucide--list-tree]'
				]}
			></span>
		{/if}
		{#if key === 'scratchpad'}<span
				class="icon-[lucide--notebook-pen] size-4 shrink-0"
				{@attach scratchpadCopy.menu}
			></span>{/if}
		{SIDE_LABELS[key as keyof typeof SIDE_LABELS]}
		{#if key === 'scratchpad' && scratchpadCopy.feedback}<span role="status" class="text-xs">
				{scratchpadCopy.feedback}
			</span>{/if}
	{:else if key === 'chat'}
		<span class="icon-[lucide--messages-square] size-4 shrink-0" {@attach chatCopy.menu}></span>Team
		Chat
		{#if chatCopy.feedback}<span role="status" class="text-xs">{chatCopy.feedback}</span>{/if}
	{:else}
		<span class="icon-[lucide--file-diff] size-4 shrink-0"></span>
		<span class="truncate" title={diff?.path}>
			{diff?.path?.split('/').pop() ?? scopeTitle(scope) ?? 'Combined diff'}
		</span>
		{#if number}<span class="truncate text-muted">
				{pullLabel(number, item?.repoId)}
			</span>
		{:else if !diff?.path && item && 'id' in item}<span class="truncate code-dense text-muted">
				{item.branch}
			</span>{/if}
	{/if}
{/snippet}

{#snippet paneTools(group: Group)}
	{@const at = terminalOf(group.active ?? '')}
	{@const snapshot = snapshots.get(group.active ?? '')}
	{#if snapshot}<MessageCopy text={snapshot.text} label="Copy conversation" />{/if}
	{#if snapshot || group.active === 'turn' || sources.has(group.active ?? '')}<WindowTools
			tools={windowTools.get(group.active ?? '') ?? []}
			wrap={wrapLines}
		/>
	{:else if at && runs[at.workspaceId]?.live.current?.available}
		<Button
			size="sm"
			variant="ghost"
			icon="icon-[lucide--plus]"
			label="New terminal"
			onclick={() => openShell(at.workspaceId, undefined, true)}
		/>
	{:else if group.active === 'diff' && diff?.path}
		<DiffViewedButton
			comparison={review.comparison}
			path={diff.path}
			sections={review.groups}
			view={review.view.current}
			onopen={openDiff}
		/>
	{/if}
{/snippet}

{#snippet notices()}
	{#each sessions as [key, m] (key)}
		{#if !m.archived && m.lastTurn === 'failed' && m.status === 'idle'}
			<!-- why is said for teammates only: the lead's own error is in the conversation above -->
			<TurnNotice
				name={members.get(m.id)?.sessions ? `${m.name} (${roster.sessionLabel(m)})` : m.name}
				interrupted={m.interrupted}
				reason={key !== id ? m.failure : undefined}
				busy={retrying.has(key)}
				signIn={codexLogin && signInStep(m.needsCodexLogin, codexLogin.current)}
				onsignin={codexLogin && (() => codexLogin.start(key))}
				oncancelsignin={codexLogin?.cancel}
				onretry={retrySession && ((prompt) => retry(key, prompt))}
			>
				{#if key !== id}
					<a
						class="quiet-action"
						onclick={(event) => inspect(event, key)}
						href={resolve(`/workspaces/[id]${activityQuery(m)}`, {
							id
						})}
					>
						View activity →
					</a>
				{/if}
			</TurnNotice>
		{/if}
	{/each}
	{#if chat.legacy && workspace?.forwardedQuestions.length}
		<ForwardedQuestions requests={workspace.forwardedQuestions} {onanswer} />
	{/if}
	{#if chat.legacy && workspace?.supervisor}
		<ConversationSupervisor
			title={workspace.supervisor.title}
			href={resolve('/workspaces/[id]', { id: workspace.supervisor.id })}
		/>
	{/if}
{/snippet}

{#snippet paneWindow(key: string)}
	{@const at = terminalOf(key)}
	{@const source = sources.get(key)}
	{@const snapshot = snapshots.get(key)}
	{#if key === 'draft' && alongside}<div class="flex min-h-0 flex-1 flex-col justify-end">
			<div class="mx-auto w-full max-w-5xl px-5 pb-5">{@render alongside()}</div>
		</div>
	{:else if snapshot}<SnapshotWindow {snapshot} ontools={toolsIn(key)} />
	{:else if source && navigation}
		{@const live = runs[source.tree]?.live.current}
		{#if live?.available}
			<SourceWindow
				getSource={navigation.getSource}
				workspaceId={source.tree}
				path={source.path}
				citation={source}
				version={live.version ?? 0}
				ontools={toolsIn(key)}
			/>
		{:else}<Notice>Checkout unavailable</Notice>{/if}
	{:else if key === 'turn' && turn}<TurnWindow
			{turn}
			label={turn.label}
			wrap={wrapLines.current}
			getTurnFile={navigation?.getTurnFile}
			ontools={toolsIn(key)}
		/>
	{:else if at && terminalNames(at.workspaceId)}
		<Terminal
			workspaceId={at.workspaceId}
			terminal={at.terminal}
			start={starting.get(key)}
			autofocus={focusTerminal === key}
			onautofocus={() => (focusTerminal = undefined)}
		/>
	{:else if key === 'diff' && diff && item}
		<div class="flex min-h-0 flex-1 flex-col" inert={pending}>
			<ReviewDiff
				{loadContext}
				comparison={review.comparison}
				sections={review.groups}
				path={diff.path}
				{scrolls}
				loadDiff={scope ? (args) => loadDiff({ ...args, scope }) : loadDiff}
				discussion={draft.discussion}
			/>
		</div>
	{:else if key === 'outline' && outlineVisible}
		<TeamOutline
			todos={chat.todos}
			{saveTodo}
			bind:this={outlinePane}
			pullsByBase={work.pullsByBase}
			ribbonFor={actions?.outlineFor}
			{comparisons}
			activePath={diffVisible && item ? { key: keyOf(item), path: diff?.path } : undefined}
			{id}
			{roster}
			{runs}
			{links}
			{inspect}
			{showTerminal}
			closeTerminal={(tree, name) => closeTab(terminalTab(tree, name))}
			{terminalTabs}
			newTerminal={(tree) => openShell(tree, undefined, true)}
			{showDiff}
			{checkoutLabel}
		/>
	{:else if key === 'work'}
		<div class="flex min-h-0 flex-1 flex-col px-2 pb-2">
			<TeamWork
				{askForTasks}
				leadId={id}
				removeMember={removeMember
					? (member) => {
							report(null);
							void removeMember?.(member).catch((error) =>
								report(problemOf(error, 'Could not remove this agent.'))
							);
						}
					: undefined}
				bind:this={workPane}
				{runs}
				{openShell}
				{inspect}
				current={inspectedId}
				{repoId}
				{repoNames}
				{comparisons}
				openDiff={(item, path, part) => {
					if (
						'id' in item &&
						!path &&
						!part &&
						navigateChanges &&
						new URLSearchParams(workSearch).get('changes') !== item.id
					)
						navigateChanges(item.id);
					else showDiff(item, path, part);
				}}
				{repositoryLink}
				activePath={diffVisible ? diff?.path : undefined}
				{actions}
				{work}
				selected={diffVisible ? item : undefined}
				{scope}
			/>
		</div>
	{:else if key === 'changes'}
		{#if item && panes.some((pane) => pane.active === 'changes')}
			<TeamReview
				{review}
				{scope}
				{item}
				{work}
				{openDiff}
				switchComparison={(next, part) => showDiff(next, undefined, part)}
				activePath={diff?.path}
				{repositoryLink}
			/>
		{/if}
	{:else if key === 'scratchpad'}
		{#if scratchpad}
			<Scratchpad bind:this={pad} text={scratchpad.text ?? ''} onsave={saveScratchpad} />
		{/if}
	{:else if key === 'chat'}
		<TeamMessages
			notices={chatVisible ? notices : undefined}
			{roster}
			{links}
			bind:this={feed}
			{workspace}
			{transcript}
			{onstoptask}
			onopensubagent={agentPane ? (child) => openAgent(id, { child }) : undefined}
			onrun={shellFor(sessions.get(id))}
			{shellFor}
			onremove={(index, text, images) =>
				threadActions?.remove({ workspaceId: id, index, text, images })}
			openPost={selection && 'input' in selection && selection.fromChat
				? assignment?.post
				: undefined}
			onthread={(input, trigger) => showActivity({ input, fromChat: true }, trigger)}
			{chat}
			{id}
			{pending}
			{ping}
			{revisit}
			{onanswer}
			{questionTarget}
		/>
	{/if}
{/snippet}

{#if execution}
	{#each owners as owner (owner.worktreeId)}
		<TeamRun
			searching={palette && owner.worktreeId !== id}
			bind:this={runs[owner.worktreeId]}
			tasks={taskSection(owner.worktreeId)}
			id={owner.worktreeId}
			{execution}
			show={showTerminal}
			{report}
		/>
	{/each}
{/if}
<TeamActions
	bind:this={actions}
	reported={outlinePane?.reportedFinished()}
	leadId={id}
	{roster}
	{work}
	{runs}
	{watchPullActions}
	{continuePull}
	{archivePull}
	{archiveTree}
	{restoreTree}
	visible={palette || ribbonsVisible}
	selectedKey={diffVisible && item && !scope ? keyOf(item) : undefined}
/>
<svelte:head><title>{title} · Geordi</title></svelte:head>
<svelte:window onkeydowncapture={keyboard} />
<main
	{@attach previewConversations(showSnapshot)}
	onpointerdowncapture={trackFocus}
	onfocusincapture={trackFocus}
	class="flex h-below-bar min-w-0 flex-col overflow-hidden md:h-dvh"
>
	<TitleBar>
		<TeamHeading
			{title}
			{prompt}
			repo={repoName}
			{usage}
			label={chat.legacy ? 'Workspace tokens' : 'Team tokens'}
		/>
		<button class="quiet-action max-w-1/2 lg:hidden" onclick={() => (showWork = !showWork)}>
			<span class="truncate">{showWork ? mainTitle : sideTitle}</span>
		</button>
	</TitleBar>
	{#if archiveProblems[id] || runProblem}
		<div class="mx-2 mb-2 flex items-center gap-2">
			<div class="min-w-0 flex-1"><Notice>{runProblem ?? archiveProblems[id]}</Notice></div>
			<Button
				variant="ghost"
				onclick={() => {
					if (runProblem) report(null);
					else delete archiveProblems[id];
				}}
			>
				Dismiss
			</Button>
		</div>
	{:else if workflowIgnored && !workflowDismissed}
		<div class="mx-2 mb-2 flex items-center gap-2 px-3 text-sm text-muted">
			<span class="icon-[lucide--info] size-4 shrink-0"></span>
			<p role="status" class="min-w-0 flex-1">
				Team Chat skipped the workflow in <code>.geordi.yml</code>. Describe the steps in plain text
				under <code>workflow</code>.
			</p>
			<Button variant="ghost" onclick={() => (workflowDismissed = true)}>Dismiss</Button>
		</div>
	{/if}
	<div class="mx-2 mb-2 flex min-h-0 flex-1" bind:clientWidth={width}>
		{#snippet mainPane()}
			<div class="relative isolate flex min-h-0 min-w-0 flex-1">
				<section
					aria-label="Team chat"
					class="flex min-h-0 min-w-0 flex-1 flex-col"
					inert={!!inspected}
				>
					<Panes
						layout={main}
						newTab={chat.legacy && alongside ? () => 'draft' : undefined}
						newLabel="New conversation"
						onchange={(next) => changeLayout('main', next)}
						{closable}
						accepts={(tab) => tab !== 'work'}
						onreceive={receive('main')}
						tab={paneTab}
						window={paneWindow}
						tools={paneTools}
					>
						{#snippet footer(group)}
							{#if group.id === chatPane.id && group.active !== 'draft' && !terminalOf(group.active ?? '')}
								<div data-pane="chat" class="mx-auto w-full max-w-5xl px-5 pb-5">
									{#if !chatVisible && waiting}
										<QuestionLink worded workspaceHref={resolve('/workspaces/[id]', { id })} />
									{/if}
									{#if !chatVisible}{@render notices()}{/if}
									<TeamComposer
										bind:this={composer}
										{id}
										{draft}
										{roster}
										{controls}
										{harnesses}
										{presets}
										{leadSuggestion}
										stop={threadActions?.stop}
										{files}
										{paths}
										{send}
										{showComment}
										posted={() => feed?.toLatest()}
									/>
								</div>
							{/if}
						{/snippet}
					</Panes>
				</section>
				{#if inspected}
					{@const session = inspected}
					{@const thread = assignment}
					{#key thread?.input ?? sessionId(session)}
						<TeamOverlay
							copy={overlayCopy}
							leadId={id}
							{expanded}
							toggle={toggleActivity}
							{links}
							{roster}
							{session}
							{thread}
							openAgent={agentPane ? openAgent : undefined}
							onclose={closeActivity}
						>
							{#if thread}
								<TeamThread
									bind:this={threadPane}
									positions={threadPositions}
									onrun={shellFor(session)}
									{roster}
									{thread}
									{session}
									{chat}
									watch={watchThread}
									actions={threadActions}
									{onanswer}
									onopensubagent={agentPane
										? (child) => openAgent(thread.session, { input: thread.input, child })
										: undefined}
								/>
							{:else if agentPane}
								{@render agentPane(
									session,
									visitAgent,
									selection && 'session' in selection ? selection.target : undefined,
									shellFor(session)
								)}
							{/if}
						</TeamOverlay>
					{/key}
				{/if}
			</div>
		{/snippet}
		<Split
			dir="row"
			a={mainPane}
			min={wide.current ? [320, 260] : [0, 0]}
			minRatio={0.5}
			collapsed={wide.current && collapsed}
			only={wide.current ? null : showWork ? 'b' : 'a'}
			bind:ratio={() => share, (team) => (splits.current = { ...splits.current, team })}
		>
			{#snippet b()}
				<div class="flex min-h-0 min-w-0 flex-1 flex-col">
					<section
						inert={pending}
						aria-label={showingChanges ? 'Review' : sideTitle}
						class="flex min-h-0 flex-1 flex-col"
					>
						<Panes
							layout={sideLayout}
							quiet
							onchange={(next) => changeLayout('side', next)}
							splits="rows"
							{closable}
							accepts={(tab) => tab !== 'chat'}
							movable={(tab) => tab !== 'work'}
							onreceive={receive('side')}
							tab={paneTab}
							window={paneWindow}
							tools={paneTools}
						>
							{#snippet actions()}
								{#if scratchpad}
									<Button
										variant="ghost"
										size="sm"
										icon="icon-[lucide--notebook-pen]"
										label="Open scratchpad"
										onclick={showScratchpad}
									/>
								{/if}
							{/snippet}
						</Panes>
					</section>
				</div>
			{/snippet}
		</Split>
	</div>
</main>
<CommandPalette
	bind:open={palette}
	label="Go to or do in this workspace"
	placeholder={choose ? 'Choose a checkout…' : 'Conversations, terminals, tasks, files…'}
	items={palette ? commands : []}
/>
