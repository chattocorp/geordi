<script lang="ts">
	import { rowsAround } from '@geordi/ui/outline';
	import { threadTitle, providePullTitles, pullTitles } from '@geordi/ui/references';
	import { createReferenceMenu } from '#lib/ui/editor-references.svelte.ts';
	import { workspaceReferences } from '#lib/references.svelte.ts';
	import { INVITEE } from '#lib/team-invite.ts';
	import { sidebarCommand, fileCommands } from './commands.ts';
	import { pressed } from '@geordi/ui/keys';
	import CommandPalette from '#lib/ui/CommandPalette.svelte';
	import { runShortcut, type Command } from '#lib/commands.ts';
	import { teamCheckoutCommands, scopedCommands } from './team-commands.ts';
	import { subagents } from '#lib/transcript.ts';
	import { releaseOf } from './OutlineRelease.svelte';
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
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { persisted } from '@geordi/ui/persisted';
	import { teamPullKey, teamPullRef } from '#lib/review.ts';
	import {
		pullTitlesFor,
		type ReferencePull,
		workLinks,
		type WorkPull
	} from '#lib/workspace-links.ts';
	import { webUrl } from '#lib/url.ts';
	import type { TeamReference } from '#lib/server/workspace-projection.ts';
	import ForwardedQuestions from './ForwardedQuestions.svelte';
	import ConversationSupervisor from './ConversationSupervisor.svelte';
	import ReviewFeedback from './ReviewFeedback.svelte';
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
		outlineForWork,
		prune,
		singleGroup,
		tabsOf,
		type Group,
		type Layout,
		type Zone
	} from '#lib/layout.ts';
	import QuestionLink from '@geordi/ui/QuestionLink.svelte';
	import type { CodexLogin, RepoSection, TurnUsage } from '@geordi/protocol';
	import Select from '#lib/ui/Select.svelte';
	import ReviewToolbar from './ReviewToolbar.svelte';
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
		reviewScopes,
		matches,
		referenceFor,
		resolveReference,
		pullLabel,
		scopeTitle,
		type LoadThread,
		sessionId,
		teamRoster,
		type Chat,
		type ExtraTree,
		type Member,
		type Pull,
		type TeamItem
	} from './team-work.ts';
	import { createTeamDraft, type TeamDraft, type Send } from './team-draft.svelte.ts';
	import Split from '#lib/ui/Split.svelte';
	import type { Feedback } from './team-feedback.ts';
	import { commentToShow } from '#lib/review-draft.svelte.ts';
	import TeamOutline, { outlineFolds, type Attention } from './TeamOutline.svelte';
	import { outlineWork, workRow, type RowPath } from './outline-rows.ts';
	import { memberSetup } from './agent-setup.ts';
	import TeamActions from './TeamActions.svelte';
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
	import ReferenceMenu from './ReferenceMenu.svelte';
	import Scratchpad from './Scratchpad.svelte';
	const SIDE_LABELS = {
		outline: 'Outline',
		changes: 'Changes',
		scratchpad: 'Scratchpad'
	};
	/** Where these open unless moved: the sidebar. */
	const SIDE_TABS = new Set(Object.keys(SIDE_LABELS));
	const SIDE = singleGroup(['outline'], { id: 'side' });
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
		issueLinks,
		continuePull,
		dismissPull,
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
		workRequest = 0,
		alongside,
		threadActions,
		watchThread,
		agentMarkdown,
		agentAsks,
		agentNested,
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
		issueLinks?: ComponentProps<typeof TeamOutline>['issueLinks'];
		continuePull?: ComponentProps<typeof TeamActions>['continuePull'];
		dismissPull?: ComponentProps<typeof TeamActions>['dismissPull'];
		archiveTree?: ComponentProps<typeof TeamActions>['archiveTree'];
		restoreTree?: ComponentProps<typeof TeamActions>['restoreTree'];
		watchChanges: WatchChanges;
		threadActions?: ComponentProps<typeof TeamThread>['actions'];
		watchThread?: WatchThread;
		alongside?: Snippet;
		workSearch?: string;
		workRequest?: number;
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
		/** Whether the agent pane shows this question of a session. */
		agentAsks?: (session: string, question: string) => boolean;
		/** Whether the agent pane shows a subagent’s conversation instead of the agent’s own. */
		agentNested?: () => boolean;
		revealConversation?: () => void;
		/** The lead's scratchpad, the team's notes (FDR-021): `null` text while there is no file. */
		scratchpad?: { text: string | null; save: ComponentProps<typeof Scratchpad>['onsave'] };
		files?: ComponentProps<typeof TeamComposer>['files'];
		paths?: ComponentProps<typeof TeamComposer>['paths'];
		send: Send;
		onanswer: NonNullable<ComponentProps<typeof TeamMessages>['onanswer']>;
	} = $props();
	const repoNames = $derived(new Map(repos?.map((repo) => [repo.id, repo.name])));
	const repoName = $derived(repoNames.get(repoId) ?? repoId);
	let composer = $state<TeamComposer>();
	let composerBox = $state<HTMLDivElement>();
	/** Leads to the message box, addressed to a member if one is given. */
	function focusComposer(to?: string) {
		selectTab('chat');
		// The editor cannot take the focus until its tab shows.
		void tick().then(() => {
			if (to) composer?.ping(to);
			composer?.focus();
		});
	}
	const draft: TeamDraft = createTeamDraft(
		untrack(() => id),
		() => chat,
		() => (diffVisible && item && ('number' in item || item.branch) ? { item, scope, local } : {}),
		() => chatShown && diffShown,
		// Reading goes on after a comment, unless the message box is already beside the diff.
		() => {
			if (chatShown) focusComposer();
		}
	);
	const pending = $derived(draft.pending);
	let feed = $state<TeamMessages>();
	let actions = $state<TeamActions>();
	let outlinePane = $state<TeamOutline>();
	const folds = outlineFolds(untrack(() => id));
	let showSide = $state(false);
	let collapsed = $state(false);
	// The measured split excludes the two 8px outer margins.
	let width = $state(0);
	const wide = $derived(width >= 480 + 8 + 296);
	type Arrangement = {
		main: Layout;
		/** The sidebar: the Outline, and what was put beside or below it. */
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
	/** `back`: where the focus returns to, the first of them that is still there. An avatar can
	 * leave its row while its conversation is open. */
	let overlay = $state.raw<{ view: View; back: HTMLElement[]; fromSide: boolean }>();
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
	// A classic workspace has nobody to invite.
	const invitable = $derived(chat.legacy ? [] : harnesses);
	const setupOf = (member: Member) =>
		memberSetup(member, harnesses, chat.sessionModels?.[sessionId(member)]);
	const { members, sessions } = $derived(roster);
	const inspected = $derived(inspectedId ? sessions.get(inspectedId) : undefined);
	const owners = $derived(roster.owners);
	let runs = $state<Record<string, TeamRun | undefined>>({});
	// A new worktree can be used before its first agent turn.
	const welcome = $derived.by(() => {
		const lead = sessions.get(id);
		if (
			chat.legacy ||
			pending ||
			!lead ||
			lead.status !== 'idle' ||
			lead.lastTurn ||
			transcript?.length ||
			chat.posts.length ||
			chat.handoffs?.length ||
			chat.questions?.length ||
			chat.waiting?.length
		)
			return;
		const run = runs[id];
		const tree = run?.live.current;
		if (!run || !tree?.available || !tree.branch || run.live.error) return;
		return {
			name: lead.name,
			branch: tree.branch,
			base: tree.target ?? tree.base,
			setup: run.runner.setupState
		};
	});
	const starting = new SvelteMap<string, Promise<unknown>>();
	const closing = new SvelteSet<string>();
	let focusTerminal = $state<string>();
	let workflowDismissed = $state(false);
	let runProblem = $state<string | null>(null);
	function report(message: string | null) {
		runProblem = message;
	}

	/** The sessions whose last turn failed or was cut off, and that wait to be told to carry on. */
	const unfinished = $derived(
		[...sessions].filter(([, m]) => !m.archived && m.lastTurn === 'failed' && m.status === 'idle')
	);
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
					openFile: async () => {},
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
		if (tab === 'chat' || tab === 'outline') return true;
		if (tab === 'diff' || tab === 'changes') return !!diff;
		if (tab === 'scratchpad') return scratchpadShown;
		const at = terminalOf(tab);
		if (!execution || !at || !owners.some((owner) => owner.worktreeId === at.workspaceId))
			return false;
		const names = terminalNames(at.workspaceId);
		return starting.has(tab) || !names || names.includes(at.terminal);
	}
	// The Outline took the place of Work, which a layout saved before may still have.
	const sideSaved = $derived(
		prune(outlineForWork(saved.main, saved.side ?? SIDE), (tab) => tab !== 'chat' && exists(tab))
	);
	const main = $derived.by(() => {
		let layout = prune(saved.main, (tab) => tab !== 'outline' && exists(tab));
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
	// The Outline stays in the sidebar. The changes and the notes start beside it.
	const sideLayout = $derived.by(() => {
		let layout = sideSaved;
		const placed = [...tabsOf(main), ...tabsOf(layout)];
		layout = add(layout, 'outline', undefined, true);
		const home = groupsOf(layout).find((group) => group.tabs.includes('outline'))?.id;
		for (const tab of ['changes', 'scratchpad'])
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
	/** A tab dropped here from the other area leaves that one. Chat and Outline stay home. */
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
	/** Names the repository of what is in another one. */
	const repoPrefix = (other?: string) => (other ? (repoNames.get(other) ?? other) + ' / ' : '');
	const extraLabel = (extra: ExtraTree) => repoPrefix(extra.repoId) + (extra.branch ?? extra.path);
	function branchFor(workspaceId: string) {
		const owner = sessions.get(workspaceId);
		const branch =
			runs[workspaceId]?.live.current?.branch || owner?.branch || workspaceId.slice(0, 8);
		const repo = repoPrefix(owner?.repoId);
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
	/** Whether the person can see the chat: a narrow window shows one side, and an agent's
	 * conversation covers it. */
	const chatShown = $derived(chatVisible && !inspected && (wide || !showSide));
	const diffVisible = $derived(panes.some((pane) => pane.active === 'diff'));
	/** Whether the person can see the diff. */
	const diffShown = $derived(
		groupsOf(main).some((pane) => pane.active === 'diff')
			? wide || !showSide
			: diffVisible && (wide ? !collapsed : showSide)
	);
	const outlineVisible = $derived(panes.some((pane) => pane.active === 'outline'));
	const ribbonsVisible = $derived(outlineVisible && (wide ? !collapsed : showSide));
	type Selection = Pick<Arrangement, 'review' | 'diff'>;
	/** Brings a tab to the front where it is, or opens it where it belongs. */
	function reveal(tab: string, selection: Selection = saved) {
		const inSide =
			tabsOf(sideLayout).includes(tab) || (!tabsOf(main).includes(tab) && SIDE_TABS.has(tab));
		const home = groupsOf(sideLayout).find((group) => group.tabs.includes('outline'))?.id;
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
			showSide = false;
			return;
		}
		const side = reveal(tab, selection);
		if (side) collapsed = false;
		showSide = side && !wide;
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
	const outlined = $derived(outlineWork(roster, chat.pullDetails));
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
	const scopes = $derived(item && reviewScopes(work, item, scope));
	function switchScope(value: string) {
		if (value === scopes?.value) return;
		const next = scopes?.choices.find((choice) => choice.value === value);
		if (next) showDiff(next.entry, undefined, next.part);
	}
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
	/** The chat, the Outline and the changes beside a diff stay; the rest can be closed. */
	const closable = (tab: string) => tab !== 'chat' && tab !== 'outline' && tab !== 'changes';
	function showScratchpad() {
		scratchpadTab.current = { ...scratchpadTab.current, open: true };
		selectTab('scratchpad');
	}
	// What this window wrote comes back from the file, perhaps after the tab closed.
	const written = new SvelteSet<string>();
	async function saveScratchpad(text: string, expected: string | null) {
		written.add(text);
		try {
			const result = await scratchpad!.save(text, expected);
			if (result) written.delete(text);
			return result;
		} catch (error) {
			written.delete(text);
			throw error;
		}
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
	/** The combined diff of a checkout has an address: opened from the Outline, it is a step back. */
	function reviewDiff(next: TeamItem, path?: string) {
		if (
			'id' in next &&
			!path &&
			navigateChanges &&
			new URLSearchParams(workSearch).get('changes') !== next.id
		)
			navigateChanges(next.id);
		else showDiff(next, path);
	}
	/** Brings the Outline to the front, at a row of it if one is given. */
	async function showOutline(path?: RowPath) {
		selectTab('outline');
		if (!path) return;
		await tick();
		await outlinePane?.jump(path);
	}
	function pathOf(key: string, section?: 'checks') {
		const pull = roster.history.find((pull) => keyOf(pull) === key);
		return pull && (section ? outlined.pullSection(pull, section) : outlined.pullRow(pull));
	}
	// A pull request can move to another row, such as that of its worktree once that is known.
	// Whoever was led to it goes along, unless they have moved on.
	let followed = $state.raw<{ key: string; section?: 'checks' }>();
	const followedRow = $derived(followed && JSON.stringify(pathOf(followed.key, followed.section)));
	let ledTo: string | undefined;
	$effect(() => {
		const row = followedRow;
		const before = ledTo;
		ledTo = row;
		untrack(() => {
			if (row && before && row !== before && outlinePane?.following(JSON.parse(before)))
				void outlinePane.jump(JSON.parse(row));
		});
	});
	function showPull(target?: Pull, section?: 'checks') {
		if (!target) return showOutline();
		const path = pathOf(keyOf(target), section);
		followed = path && { key: keyOf(target), section };
		if (path) return showOutline(path);
		// A dismissed pull request has no row. The checkout on its branch may.
		const tree = target.worktreeId;
		return showOutline(tree && runs[tree] ? outlined.treeRow(tree) : undefined);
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
			chat.pulls.map(({ number, repoId: other, linkedUrl, title, state }) => {
				const key = teamPullKey(number, other);
				const detail = chat.pullDetails[key];
				return {
					key,
					label: pullLabel(number, other),
					repoId: other ?? repoId,
					number,
					title: detail?.title ?? title ?? repoNames.get(other ?? repoId) ?? repoName,
					state: detail && detail.state !== 'unknown' ? detail.state : state,
					url: webUrl(detail?.url ?? linkedUrl)
				};
			})
		)
	);
	const currentPulls = $derived<(ReferencePull & { key: string; label: string })[]>(
		JSON.parse(linkable)
	);
	const threadLinks = $derived<WorkPull[]>(
		currentPulls.map(({ key, label, title, state, url, repoId, number }) => ({
			key,
			label,
			title: threadTitle('pull', state, title),
			description: 'PR · ' + title,
			href: url ?? repositoryPull(repoId, number)
		}))
	);
	const inheritedTitles = pullTitles();
	const titles = $derived(pullTitlesFor(currentPulls, inheritedTitles?.()));
	providePullTitles(() => titles);
	const menu = createReferenceMenu(
		workspaceReferences(
			() => repoId,
			() => ({
				id,
				members: chat.members,
				commands: controls?.completions,
				pulls: threadLinks.map(({ label, href, title, description }) => ({
					text: label,
					href,
					title,
					description
				}))
			})
		)
	);
	function followReference(event: MouseEvent) {
		if (
			event.button ||
			event.metaKey ||
			event.ctrlKey ||
			event.shiftKey ||
			event.altKey ||
			!(event.target instanceof Element)
		)
			return;
		const a = event.target.closest<HTMLAnchorElement>('a.reference-pill, a:has(.reference-pill)');
		const href = a?.getAttribute('href');
		if (!href || !a) return;
		// Tiptap sets target="_blank" on all its links. Keep local navigation in this window.
		if (href.startsWith('/workspaces/') || href.startsWith('/repos/')) a.removeAttribute('target');
		const pull = roster.history.find(
			(p) =>
				links.pull(href)?.key === teamPullKey(p.number, p.repoId) ||
				href === repositoryPull(p.repoId ?? repoId, p.number)
		);
		if (pull) {
			event.preventDefault();
			event.stopPropagation();
			void showPull(pull);
		}
	}
	const links = $derived(
		workLinks(threadLinks, (key) => {
			const ref = teamPullRef(key);
			showPull(chat.pulls.find((pull) => matches(pull, ref)));
		})
	);
	// The forge may report the requested PR after the first workspace view.
	// Only a new URL or a change of destination should move the person's focus.
	let linkedDiff = false;
	let resumeTree = $state<string>();
	// Follow the sidebar request once, as soon as the checkout arrives. Later
	// edits and viewed marks must not move the reader to a different file.
	$effect.pre(() => {
		if (!resumeTree) return;
		if (
			!diffVisible ||
			diff?.path ||
			scope ||
			!item ||
			!('id' in item) ||
			item.id !== resumeTree ||
			review.comparison.error
		) {
			resumeTree = undefined;
			return;
		}
		if (!review.comparison.files) return;
		const path = review.firstUnread;
		resumeTree = undefined;
		if (path) untrack(() => openDiff(path));
	});
	const destination = $derived(workDestination(chat, id, repoId, workSearch));
	const destinationKey = $derived(
		destination && destination !== 'all' ? keyOf(destination) : destination
	);
	$effect(() => {
		// Read first: another address with the same destination is a new request.
		void workRequest;
		const search = workSearch;
		const params = new URLSearchParams(search);
		resumeTree = undefined;
		const key = destinationKey;
		if (!key) {
			if ((linkedDiff && !search) || params.get('tab') === 'chat') untrack(() => selectTab('chat'));
			linkedDiff = false;
			return;
		}
		untrack(() => {
			const target = destination;
			if (!target) return;
			if (target !== 'all' && 'id' in target) {
				linkedDiff = true;
				showDiff(target);
				if (params.has('resume')) resumeTree = target.id;
				return;
			}
			linkedDiff = false;
			selectTab('chat');
			void showPull(
				target === 'all' ? undefined : target,
				params.get('section') === 'pull' ? undefined : 'checks'
			);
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
	// The visible pane already has tabs. Offer only destinations on the other side.
	const hiddenLayout = $derived(showSide ? main : sideLayout);
	const returnToOther = $derived(
		groupsOf(hiddenLayout).some(
			({ active }) => active && !['chat', 'outline', 'diff'].includes(active)
		)
	);
	const sideTitle = $derived(
		SIDE_LABELS[groupsOf(sideLayout)[0]?.active as keyof typeof SIDE_LABELS] ?? 'Outline'
	);
	const splits = persisted<{ team?: number }>('geordi:team-splits', {});
	// Let the default Outline give up space before squeezing the editor.
	// An explicit split is still remembered at its original proportion.
	const outlineWidth = $derived(Math.max(296, Math.min(352, width - 524)));
	const share = $derived(splits.current.team ?? (wide ? 1 - outlineWidth / (width - 8) : 0.7));
	function showActivity(view: View, trigger?: HTMLElement) {
		focusedTree = undefined;
		focusedTab = 'chat';
		// The same session may be showing a nested conversation.
		if ('session' in view && !assignment && view.session === inspectedId) revealConversation?.();
		const focused = document.activeElement;
		const from = trigger ?? (focused instanceof HTMLElement ? focused : undefined);
		overlay = {
			view,
			// What was pressed can be in the pane this replaces: then back to where that came from.
			back: (!trigger && overlay?.back) || [
				...(from ? [from, ...rowsAround(from)] : []),
				...(overlay?.back ?? [])
			],
			fromSide: trigger ? showSide || !!overlay?.fromSide : (overlay?.fromSide ?? showSide)
		};
		navigateActivity?.(activity);
		showSide = false;
	}
	function closeActivity() {
		focusedTree = undefined;
		focusedTab = 'chat';
		const previous = overlay;
		dismissActivity();
		if (previous?.fromSide && !wide) showSide = true;
		void tick().then(() =>
			previous?.back.find((node) => node.isConnected)?.focus({ preventScroll: true })
		);
	}
	function openAgent(key: string, target?: ThreadTarget, trigger?: HTMLElement) {
		if (!agentPane || !sessions.has(key)) return false;
		if (chat.legacy && key === id && !target) return visitAgent(key, trigger);
		showActivity({ session: key, target }, trigger);
		return true;
	}
	/** Each session lists its active delivery last, including resumed assignments. */
	const latestThread = (key: string) => chat.threads?.findLast((t) => t.session === key);
	function visitAgent(key: string, trigger?: HTMLElement): boolean {
		if (key === id) {
			selectTab('chat');
			return true;
		}
		// Pin the delivery so new work cannot redirect an open reply.
		const thread = latestThread(key);
		if (!thread) return openAgent(key, undefined, trigger);
		showActivity({ input: thread.input }, trigger);
		return true;
	}
	function inspect(event: MouseEvent, key: string) {
		if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		const trigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
		if (visitAgent(key, trigger)) event.preventDefault();
	}
	const questions = $derived.by(() => {
		if (chat.legacy) {
			const request = transcript?.find(
				(item) =>
					item.kind === 'question' &&
					item.open &&
					item.route !== 'parent' &&
					item.blocking !== false
			);
			return request?.kind === 'question' ? [{ request, workspaceId: id, seq: 0 }] : [];
		}
		return (
			chat.questions?.filter(({ request }) => request.open && request.blocking !== false) ?? []
		);
	});
	const waiting = $derived(questions.at(0));
	/** Whether the pane over the chat shows an agent's own conversation, which says by itself
	 * that its turn failed: neither a thread nor a subagent's conversation does. */
	const ownConversation = $derived(!!inspected && !assignment && !agentNested?.());
	/** Whether the pane over the chat shows this question of a session by itself. */
	function askedInPane(session: string, question: string) {
		return assignment
			? session === assignment.session && !!threadPane?.asks(question)
			: !!agentAsks?.(session, question);
	}
	/** A classic workspace answers what its children ask in the line itself. */
	const requests = $derived((chat.legacy && workspace?.forwardedQuestions) || []);
	/** What waits for the person. `open`: the thread it is said under, which needs no link. */
	type Waiting = {
		question?: { seq: number };
		sessions: typeof unfinished;
		requests: typeof requests;
		open?: number;
	};
	const everything: Waiting = $derived({ question: waiting, sessions: unfinished, requests });
	/** What of it the pane over the chat does not show by itself. */
	const elsewhere: Waiting = $derived({
		question: questions.find((q) => !askedInPane(q.workspaceId, q.request.id)),
		sessions: unfinished.filter(([key]) => !ownConversation || key !== inspectedId),
		requests: requests.filter((q) => !askedInPane(q.workspaceId, q.id)),
		open: assignment?.input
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
	/** Leads to a question that waits, by its `seq`, or to the first one. */
	export function revealQuestion(seq?: number) {
		if (chat.legacy && !waiting) {
			const aide = workspace?.aides.find((a) => a.asking);
			if (aide) {
				visitAgent(aide.id);
				return;
			}
		}
		selectTab('chat');
		const target = questions.find((q) => q.seq === seq) ?? waiting;
		if (!target) return;
		questionTarget = {
			seq: target.seq,
			lead: target.workspaceId === id ? target.request.id : undefined,
			done() {
				questionTarget = undefined;
			}
		};
	}
	function answer(session: string) {
		const question = questions.find((q) => q.workspaceId === session);
		if (question) revealQuestion(question.seq);
		else visitAgent(session);
	}

	const teamAttention = $derived.by((): Attention | undefined => {
		const asking = [...sessions].filter(([, m]) => !m.archived && m.asking);
		const session = waiting?.workspaceId ?? asking[0]?.[0];
		const count = questions.length || asking.length;
		if (session)
			return {
				tone: 'accent',
				label: count === 1 ? '1 question' : count + ' questions',
				open: () => answer(session)
			};
		const stopped = unfinished[0]?.[0];
		if (stopped)
			return {
				tone: 'danger',
				label: unfinished.length + ' stopped',
				open: () => visitAgent(stopped)
			};
	});

	const workAttention = $derived.by((): Attention | undefined => {
		const pulls = roster.history.filter((p) => p.state === 'open');
		const details = (p: Pull) => chat.pullDetails[teamPullKey(p.number, p.repoId)];
		const failing = pulls.filter((p) => (details(p)?.checks?.state ?? p.checks) === 'failure');
		const first = failing[0];
		if (first) {
			const failed = details(first)?.checks?.failed;
			const label =
				failing.length > 1
					? failing.length + ' failing PRs'
					: !failed
						? 'Checks failing'
						: failed === 1
							? '1 failed check'
							: failed + ' failed checks';
			return { tone: 'danger', label, open: () => void showPull(first, 'checks') };
		}
		const conflict = pulls.find((p) => details(p)?.conflicts);
		if (conflict)
			return { tone: 'danger', label: 'Conflicts', open: () => void showPull(conflict) };
		for (const state of ['failed', 'review']) {
			const checkout = roster.checkouts.find(({ tree }) => {
				const run = runs[tree];
				return run?.live.current?.available && run.runner.setupState === state;
			});
			if (checkout)
				return {
					tone: state === 'failed' ? 'danger' : 'accent',
					label: state === 'failed' ? 'Setup failed' : 'Review setup',
					open: () => void showOutline(outlined.treeRow(checkout.tree))
				};
		}
	});
	const outlineAttention = $derived(teamAttention ?? workAttention);

	function remove(member: string) {
		report(null);
		removeMember?.(member).catch((error) =>
			report(problemOf(error, 'Could not remove this agent.'))
		);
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
		focusedTab = el.dataset.pane ?? 'outline';
	}
	function context() {
		if (focusedTree !== undefined) return focusedTree;
		if (inspected && focusedTab === 'chat') return inspected.worktreeId;

		if (focusedTab === 'outline') return '';
		if (focusedTab === 'diff' || focusedTab === 'changes')
			return (item && ('id' in item ? item.id : item.worktreeId)) || '';
		if (focusedTab === 'turn') return turn && sessions.get(turn.workspaceId)?.worktreeId;
		return terminalOf(focusedTab)?.workspaceId ?? sources.get(focusedTab)?.tree ?? id;
	}
	const sideCommand = $derived(
		sidebarCommand(wide ? !collapsed : showSide, () => {
			if (wide) collapsed = !collapsed;
			else showSide = !showSide;
		})
	);
	const revealSection = (tree: string, section: Parameters<typeof outlined.treeSection>[1]) =>
		showOutline(outlined.treeSection(tree, section));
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
					.filter((p) => p.worktreeId === tree || roster.linkedByTree.get(tree) === p)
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
			if (releaseOf(run))
				add({
					group: 'Windows',
					id: 'notes',
					label: 'Release notes',
					icon: 'icon-[lucide--package]',
					run: () => revealSection(tree, 'release')
				});
			if (live?.available && run?.runner.listed)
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
				run: () => focusComposer()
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
		else if (invitable?.length && !draft.mentions.includes(INVITEE) && !pending)
			conversations.push({
				group: 'Conversations',
				id: 'invite',
				label: 'Add agent…',
				keywords: 'New conversation',
				icon: 'icon-[lucide--user-plus]',
				run: () => focusComposer(INVITEE)
			});
		result.push(sideCommand, {
			group: 'Windows',
			id: 'outline',
			label: 'Outline',
			run: () => selectTab('outline')
		});
		if (issueLinks)
			result.push({
				group: 'Next steps',
				id: 'link-issue',
				label: 'Link issue…',
				icon: 'icon-[lucide--circle-dot]',
				run: async () => {
					await showOutline(workRow);
					outlinePane?.linkIssue();
				}
			});
		if (scratchpad)
			result.push({ group: 'Windows', id: 'scratchpad', label: 'Scratchpad', run: showScratchpad });
		if (turn)
			result.push({
				group: 'Windows',
				id: 'turn',
				label: turn.label,
				run: () => selectTab('turn')
			});
		const rows = outlined.all.flatMap(({ pull, checkouts, key }) => {
			// Several worktrees on a pull request have rows of their own.
			const tree = checkouts.length === 1 ? checkouts[0].tree : undefined;
			const each = checkouts.length > 1 ? checkouts : [];
			return [
				{ key, pull, tree },
				...each.map(({ tree }) => ({ key: tree, pull: undefined, tree }))
			];
		});
		for (const { key, tree, pull } of rows.toSorted(
			(a, b) => Number(b.tree === current) - Number(a.tree === current)
		)) {
			const local = tree ? roster.localById.get(tree) : undefined;
			const session = tree ? sessions.get(tree) : undefined;
			const path = tree ? outlined.treeRow(tree) : outlined.pullRow(pull!);
			const repo = repoNames.get((pull ?? session)?.repoId ?? repoId) ?? repoName;
			const detail = [pull && '#' + pull.number, tree ? checkoutLabel(tree) : repo]
				.filter(Boolean)
				.join(' · ');
			const title = pull?.title ?? local?.title ?? session?.title;
			const add = (command: Command) =>
				result.push({
					...command,
					id: JSON.stringify(['row', key, command.id]),
					detail,
					keywords: title + ' ' + repo
				});
			if (pull) {
				add({
					group: 'Windows',
					id: 'pr',
					label: 'Pull request #' + pull.number,
					run: () => void showPull(pull)
				});
				if (pull.stats?.files !== 0)
					add({ group: 'Windows', id: 'diff', label: 'Combined diff', run: () => showDiff(pull) });
			}
			if (local?.files || (pull && pull.stats?.files !== 0))
				add({
					group: 'Windows',
					id: 'changes',
					label: 'Changes',
					run: () =>
						void showOutline(
							tree ? outlined.treeSection(tree, 'changes') : outlined.pullSection(pull!, 'changes')
						)
				});
			for (const action of actions?.steps({ pull, tree }) ?? [])
				add({
					group: 'Next steps',
					id: action.id,
					label: action.label,
					icon: action.icon,
					run: () => {
						void showOutline(path);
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
		{#if key === 'outline'}<span class="icon-[lucide--list-tree] size-4 shrink-0"></span>{/if}
		{#if key === 'scratchpad'}<span
				class="icon-[lucide--notebook-pen] size-4 shrink-0"
				{@attach scratchpadCopy.menu}
			></span>{/if}
		<span class="truncate">{SIDE_LABELS[key as keyof typeof SIDE_LABELS]}</span>
		{#if key === 'outline' && !outlineVisible && outlineAttention}
			<span
				aria-hidden="true"
				title={outlineAttention.label}
				class={['dot', outlineAttention.tone === 'danger' ? 'bg-danger' : 'bg-accent']}
			></span>
		{/if}
		{#if key === 'scratchpad' && scratchpadCopy.feedback}<span role="status" class="text-xs">
				{scratchpadCopy.feedback}
			</span>{/if}
	{:else if key === 'chat'}
		<span class="icon-[lucide--messages-square] size-4 shrink-0" {@attach chatCopy.menu}
		></span><span class="truncate"><span class="@max-sm/tabs:sr-only">Team</span> Chat</span>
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

{#snippet picker()}
	{#if scopes}
		<Select
			label="Changes to show"
			options={scopes.choices}
			bind:value={() => scopes?.value, switchScope}
		/>
	{/if}
{/snippet}

{#snippet comparisonContext()}
	{#if item && scopes}
		{@const branch = 'id' in item ? item.branch : review.comparison.branch}
		{@const target = review.comparison.target}
		{@const source =
			scopes.choices.find((choice) => choice.value === scopes.value)?.label ?? 'Worktree'}
		{@const detail = target ? (branch ? branch + ' → ' + target : 'into ' + target) : branch}
		{@const hint = detail ? source + ' · ' + detail : source}
		<div
			class="flex max-w-2/5 min-w-0 items-center gap-1 text-xs text-muted @max-md/review:max-w-full @max-md/review:basis-full"
			title={hint}
		>
			{#if scopes.choices.length > 1}
				<Select
					label="Compare changes"
					title={hint}
					options={scopes.choices}
					bind:value={() => scopes?.value, switchScope}
				/>
			{:else}
				<span class="truncate px-2">{source}</span>
			{/if}
			{#if detail}
				<span class="mr-2 truncate code-dense @md/review:@max-2xl/review:hidden">{detail}</span>
			{/if}
		</div>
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
	{/if}
{/snippet}

{#snippet turnNotices({ sessions, requests, open }: Waiting)}
	{#each sessions as [key, m] (key)}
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
			{#if key !== id && (open === undefined || latestThread(key)?.input !== open)}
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
	{/each}
	{#if requests.length}
		<ForwardedQuestions {requests} {onanswer} />
	{/if}
{/snippet}

<!-- Out of sight behind an agent's conversation, but in its place: nothing moves back there,
     and the focus can return to it. -->
{#snippet chatNotices()}
	<div class={[inspected && 'invisible']}>
		{@render turnNotices(everything)}
		{#if chat.legacy && workspace?.supervisor}
			<ConversationSupervisor
				title={workspace.supervisor.title}
				href={resolve('/workspaces/[id]', { id: workspace.supervisor.id })}
			/>
		{/if}
	</div>
{/snippet}

<!-- What waits for the person, for where the chat is not on screen. Each area has it at its
     foot, and only one of them shows at a time. -->
{#snippet waitingLine(line: Waiting, covered = false)}
	{#if line.question || line.sessions.length || line.requests.length}
		<div class={['mx-auto w-full max-w-5xl shrink-0 px-5 py-2', covered && 'invisible']}>
			{#if line.question}
				<QuestionLink
					worded
					workspaceHref={resolve('/workspaces/[id]', { id })}
					question={line.question.seq}
				/>
			{/if}
			{@render turnNotices(line)}
		</div>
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
		{:else}<Notice>Worktree unavailable</Notice>{/if}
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
			<ReviewToolbar
				context={comparisonContext}
				comparison={review.comparison}
				path={diff.path}
				sections={review.groups}
				view={review.view.current}
				onopen={openDiff}
			/>
			<ReviewDiff
				onopen={openDiff}
				{loadContext}
				comparison={review.comparison}
				sections={review.groups}
				path={diff.path}
				{scrolls}
				loadDiff={scope ? (args) => loadDiff({ ...args, scope }) : loadDiff}
				discussion={draft.discussion}
			/>
			{#if diffShown && draft.comments.length && composerBox}
				<ReviewFeedback
					count={draft.comments.length}
					{chatShown}
					{composerBox}
					focus={() => composer?.focus()}
				/>
			{/if}
		</div>
	{:else if key === 'outline' && outlineVisible}
		<TeamOutline
			todos={chat.todos}
			{saveTodo}
			bind:this={outlinePane}
			work={outlined}
			unavailable={chat.unavailablePulls}
			issues={chat.issues}
			{issueLinks}
			{repoId}
			ribbonFor={actions?.ribbonFor}
			{answer}
			{teamAttention}
			{workAttention}
			{folds}
			{repositoryLink}
			{extraLabel}
			removeMember={removeMember && remove}
			{setupOf}
			{comparisons}
			activePath={diffVisible && item ? { key: keyOf(item), path: diff?.path } : undefined}
			{id}
			{roster}
			{runs}
			{inspect}
			inspected={inspectedId}
			{showTerminal}
			closeTerminal={(tree, name) => closeTab(terminalTab(tree, name))}
			{terminalTabs}
			{openShell}
			showDiff={reviewDiff}
			{checkoutLabel}
		/>
	{:else if key === 'changes'}
		{#if item && panes.some((pane) => pane.active === 'changes')}
			<TeamReview
				picker={scopes && scopes.choices.length > 1 ? picker : undefined}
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
			<Scratchpad bind:this={pad} workspaceId={id} text={scratchpad.text} onsave={saveScratchpad} />
		{/if}
	{:else if key === 'chat'}
		{#if welcome}
			<div class="scroller flex min-h-0 flex-1 flex-col px-5">
				<section class="m-auto max-w-md py-6 text-center">
					<h2 class="title">{welcome.setup ? 'Your Git worktree' : 'Your worktree is ready'}</h2>
					<p class="mt-2 text-sm text-muted">
						<code class="code-dense wrap-anywhere text-ink">{welcome.branch}</code>
						{#if welcome.base}
							based on <code class="code-dense wrap-anywhere text-ink">{welcome.base}</code>{/if}
					</p>
					<p class="mt-5 text-pretty">
						{#if welcome.setup === 'running'}Running the repository setup script…
						{:else if welcome.setup === 'failed'}Setup failed.
						{:else if welcome.setup === 'review'}Setup needs your approval.
						{:else}Send {welcome.name} your first message.{/if}
					</p>
					<div class="mt-3 flex flex-wrap justify-center gap-2">
						{#if welcome.setup}<Button size="sm" onclick={() => showOutline(outlined.treeRow(id))}>
								Show setup
							</Button>{/if}
						{#if terminalNames(id)}<Button
								size="sm"
								icon="icon-[lucide--square-terminal]"
								onclick={() => openShell(id)}
							>
								Open terminal
							</Button>{/if}
					</div>
					<p class="mt-6 text-sm text-balance text-muted">
						You can start another workspace in parallel. Agents keep working when you close this
						window.
					</p>
				</section>
			</div>
		{:else}
			<TeamMessages
				notices={chatVisible ? chatNotices : undefined}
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
				onagent={(session, trigger) => openAgent(session, undefined, trigger)}
				onwithdraw={threadActions &&
					(({ session, index, text, images }) =>
						threadActions.remove({ workspaceId: session, index, text, images }))}
				{chat}
				{id}
				{pending}
				ping={focusComposer}
				{revisit}
				{onanswer}
				{questionTarget}
			/>
		{/if}
		<!-- Inside its tab: hidden with it on the others, it keeps the draft and what is uploading. -->
		<div bind:this={composerBox} class="mx-auto w-full max-w-5xl px-5 pb-5">
			<TeamComposer
				bind:this={composer}
				{id}
				{draft}
				{roster}
				{controls}
				harnesses={invitable}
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

{#if execution}
	{#each owners as owner (owner.worktreeId)}
		<TeamRun
			searching={palette && owner.worktreeId !== id}
			bind:this={runs[owner.worktreeId]}
			revealTasks={() => {
				for (const row of outlined.treeSection(owner.worktreeId, 'tasks')) folds.setOpen(row, true);
			}}
			id={owner.worktreeId}
			{execution}
			show={showTerminal}
			{report}
		/>
	{/each}
{/if}
<TeamActions
	bind:this={actions}
	leadId={id}
	{roster}
	{runs}
	{watchPullActions}
	{continuePull}
	{dismissPull}
	{archiveTree}
	{restoreTree}
	visible={palette || ribbonsVisible}
/>
<svelte:head><title>{title} · Geordi</title></svelte:head>
<svelte:window onkeydowncapture={keyboard} />
<main
	{@attach previewConversations(showSnapshot)}
	onclickcapture={followReference}
	onpointerdowncapture={trackFocus}
	onfocusincapture={trackFocus}
	class="flex h-below-bar min-w-0 flex-col overflow-hidden md:h-dvh"
>
	{#if menu.box && menu.items.length}
		<ReferenceMenu
			items={menu.items}
			active={menu.active}
			box={menu.box}
			choose={menu.choose}
			{titles}
		/>
	{/if}
	<TitleBar>
		<TeamHeading
			{title}
			{prompt}
			repo={repoName}
			{usage}
			label={chat.legacy ? 'Workspace tokens' : 'Team tokens'}
		/>
		{#if !wide}
			<div class="tools shrink-0">
				{#if returnToOther || (showSide && inspected)}
					<Button
						variant="ghost"
						size="sm"
						icon="icon-[lucide--arrow-left]"
						label="Return to previous pane"
						onclick={() => (showSide = !showSide)}
					/>
				{/if}
				{#if showSide}
					<Button
						variant="ghost"
						size="sm"
						icon="icon-[lucide--messages-square]"
						aria-label="Team Chat"
						onclick={() => selectTab('chat')}
					>
						Chat
					</Button>
				{:else}
					<Button
						variant="ghost"
						size="sm"
						icon="icon-[lucide--list-tree]"
						onclick={() => selectTab('outline')}
					>
						Outline
					</Button>
				{/if}
				{#if tabsOf(hiddenLayout).includes('diff')}
					<Button
						variant="ghost"
						size="sm"
						icon="icon-[lucide--file-diff]"
						onclick={() => selectTab('diff')}
					>
						Diff
					</Button>
				{/if}
			</div>
		{/if}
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
						accepts={(tab) => tab !== 'outline'}
						onreceive={receive('main')}
						tab={paneTab}
						window={paneWindow}
						tools={paneTools}
					>
						{#snippet footer(group)}
							{#if group.id === chatPane.id && !chatVisible}
								{@render waitingLine(everything, !!inspected)}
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
							{@render waitingLine(elsewhere)}
						</TeamOverlay>
					{/key}
				{/if}
			</div>
		{/snippet}
		<Split
			dir="row"
			a={mainPane}
			min={wide ? [320, 260] : [0, 0]}
			minRatio={0.5}
			collapsed={wide && collapsed}
			only={wide ? null : showSide ? 'b' : 'a'}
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
							movable={(tab) => tab !== 'outline'}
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
							{#snippet footer(group)}
								<!-- A narrow window shows the sidebar instead of the chat. -->
								{#if !wide && group.id === groupsOf(sideLayout).at(-1)?.id}
									{@render waitingLine(everything)}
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
	placeholder={choose ? 'Choose a worktree…' : 'Conversations, terminals, tasks, files…'}
	items={palette ? commands : []}
/>
