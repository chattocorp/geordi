<script lang="ts">
	import './layout.css';
	import { sidebarMotion } from '#lib/ui/sidebar-motion.ts';
	import favicon from '#lib/assets/favicon.svg';
	import { readPreviews, savePreviews } from '#lib/sidebar-preview.ts';
	import { onMount, tick, untrack } from 'svelte';
	import { innerWidth } from 'svelte/reactivity/window';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ConnectionIndicator from '#lib/components/ConnectionIndicator.svelte';
	import Logo from '#lib/components/Logo.svelte';
	import RepoIcon from '#lib/components/RepoIcon.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import SidebarToggle from '#lib/components/SidebarToggle.svelte';
	import Sidebar from '#lib/components/Sidebar.svelte';
	import { initShowSnoozed, openSettings, sections } from '#lib/components/settings.svelte.ts';
	import CommandPalette from '#lib/ui/CommandPalette.svelte';
	import { runShortcut } from '#lib/commands.ts';
	import { globalCommands } from '#lib/components/commands.ts';
	import AddRepository from '#lib/components/AddRepository.svelte';
	import { theme } from '#lib/theme.svelte.ts';
	import { daemon } from '#lib/daemon.svelte.ts';
	import { nextUnread, stepThrough } from '#lib/family.ts';
	import { sidebarList } from '#lib/sidebar-attention.ts';
	import { progressOf } from '#lib/components/workspace/review.svelte.ts';
	import { pressed } from '@geordi/ui/keys';
	import { ask, badge, isLooking, seen, unread, watch } from '#lib/notifications.svelte.ts';
	import { persisted } from '@geordi/ui/persisted';
	import { archiving, beingArchived } from '#lib/components/workspace/archive.svelte.ts';
	import { releaseReview } from '#lib/components/workspace/release-review.svelte.ts';
	import ReleaseConfirm from '#lib/components/workspace/ReleaseConfirm.svelte';
	import ArchiveConfirm from '#lib/components/workspace/ArchiveConfirm.svelte';
	import { pickRepo } from '#lib/components/workspace/NewWorkspace.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import ContextMenu from '#lib/ui/ContextMenu.svelte';
	import { setTitleBarLead } from '@geordi/ui/TitleBar.svelte';
	import { connect, connection, follow } from '#lib/live.svelte.ts';
	import type { Navigation } from '#lib/server/views.ts';
	import { providePullTitles } from '@geordi/ui/references';
	import { pullTitlesFor, setWorkspaceLinks, workspaceLinks } from '#lib/workspace-links.ts';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	// everything live on the page comes over one connection: this is where it starts
	// svelte-ignore state_referenced_locally
	connect(data.live);

	const lost = $derived(connection.state === 'lost');
	const nav = follow<Navigation>('navigation');
	let previews = $state.raw(readPreviews());
	onMount(() => {
		// Stop showing old signs if the daemon never connects.
		const expiry = setTimeout(() => {
			previews = new Map();
		}, 30_000);
		const save = () => {
			if (nav.current) savePreviews(nav.current.workspaces);
		};
		window.addEventListener('pagehide', save);
		return () => {
			clearTimeout(expiry);
			window.removeEventListener('pagehide', save);
		};
	});
	// Coalesce the burst of live rows during startup into a single storage write.
	$effect(() => {
		const rows = nav.current?.workspaces;
		if (!rows) return;
		const timer = setTimeout(() => savePreviews(rows), 300);
		return () => clearTimeout(timer);
	});

	/** The workspace on screen, if any. */
	const viewed = $derived(page.url.pathname.match(/^\/workspaces\/([^/]+)$/)?.[1] ?? null);

	// Branches and pull requests named in agent output link to their workspaces. Rebuilt
	// only when one of those changes: every conversation on screen is rendered anew then.
	const linkable = $derived(
		JSON.stringify(
			(nav.current?.workspaces ?? []).map(({ id, repoId, branch, pull }) => ({
				id,
				repoId,
				branch,
				pull
			}))
		)
	);
	const links = $derived(workspaceLinks(JSON.parse(linkable), viewed));
	setWorkspaceLinks(() => links);
	const knownPulls = $derived(JSON.stringify(nav.current?.referencePulls ?? []));
	const titles = $derived(pullTitlesFor(JSON.parse(knownPulls)));
	providePullTitles(() => titles);

	// Tells of workspaces that need the person, out of their sight (FDR-008)…
	$effect(() => {
		const all = nav.current?.workspaces;
		if (all) untrack(() => watch(all, viewed, (id) => goto(resolve('/workspaces/[id]', { id }))));
	});
	// …and what they look at, they have seen. The rest is counted on the Dock.
	$effect(() => {
		if (viewed && isLooking()) seen(viewed);
	});
	$effect(badge);
	// A daemon has connected: what none could say before is asked again (`daemon.svelte.ts`).
	let daemonConnected = false;
	$effect(() => {
		const connected = !!nav.current && nav.current.harnesses !== null;
		if (connected && !daemonConnected) daemon.connections++;
		daemonConnected = connected;
	});

	// The sidebar can be hidden and made wider or narrower; both are remembered here.
	const sidebar = persisted('geordi:nav', { open: true, width: 256 });
	// Only the docked sidebar takes space and remembers its visibility.
	const windowWidth = $derived(innerWidth.current ?? 1320);
	const compact = $derived(windowWidth < 768 || (!!viewed && windowWidth < 900 + 240));
	const docked = $derived(!compact && sidebar.current.open);
	const visibleSidebar = sidebarMotion(() => docked);
	let overlay = $state(false);
	const sidebarOpen = $derived(docked || overlay);
	let repositoryPickerOpen = $state(false);
	function closeOverlay() {
		overlay = false;
		repositoryPickerOpen = false;
	}
	afterNavigate(closeOverlay);
	function toggleSidebar() {
		if (overlay) return closeOverlay();
		if (compact) overlay = true;
		else {
			repositoryPickerOpen = false;
			sidebar.current = { ...sidebar.current, open: !docked };
		}
	}
	setTitleBarLead(() => (docked ? undefined : lead));
	const maxWidth = $derived(
		Math.max(240, Math.min(720, windowWidth - (viewed && !compact ? 900 : 600)))
	);
	const clampWidth = (width: number) => Math.round(Math.min(maxWidth, Math.max(240, width)));
	/** What the sidebar has folded away: also what the previous and next workspace skip. */
	const folded = persisted<string[]>('geordi:folded', []);
	const repoOrder = persisted<string[]>('geordi:repo-order', []);
	const workspaceOrder = persisted<string[]>('geordi:workspace-order', []);
	/** The repository the sidebar shows alone, if any: also all the previous and next workspace go to. */
	const focus = persisted<string | null>('geordi:focus', null);
	const showSnoozed = initShowSnoozed();
	let attentionFolds = $state<{ current: string[] }>();
	const list = $derived(
		sidebarList(
			nav.current,
			{
				showSnoozed: showSnoozed.current,
				focus: focus.current,
				order: workspaceOrder.current,
				repoOrder: repoOrder.current,
				viewed
			},
			(item) => beingArchived.has(item.id) || !!progressOf(item)
		)
	);

	function stepWorkspace(step: 1 | -1 | 'unread' | 'attention') {
		if (step === 'attention') {
			const next = list.nextAttention();
			if (next)
				void goto(resolve(`/workspaces/[id]?${new URLSearchParams(next.query)}`, { id: next.id }));
			return;
		}
		const filter = step === 'unread' ? undefined : attentionFolds;
		const order = list.order(filter?.current ?? folded.current, !!filter);
		const to =
			step === 'unread' ? nextUnread(order, viewed, unread) : stepThrough(order, viewed, step);
		if (!to) return;
		if (step === 'unread') attentionFolds = undefined;
		void goto(resolve('/workspaces/[id]', { id: to.id }));
	}

	/** Begins a workspace, on the start page; `choosing` its repository first. */
	function newWorkspace(choosing = false) {
		if (choosing) pickRepo();
		if (page.url.pathname !== resolve('/')) void goto(resolve('/'));
	}

	// Every workspace to go to, and what can be done from anywhere, found by typing a few letters.
	let commands = $state(false);
	let adding = $state<AddRepository>();
	/**
	 * The workspaces as recently active as they were when the palette opened: kept while it
	 * is open, so that agents at work don't reorder the list under the keyboard.
	 */
	let recency = $state.raw<string[]>([]);
	function showCommands(open: boolean) {
		if (open && !commands)
			recency = [...(nav.current?.workspaces ?? [])]
				.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
				.map(({ id }) => id);
		commands = open;
	}
	const commandList = $derived(
		globalCommands({
			nav: nav.current,
			viewed,
			recency,
			anyUnread: unread.size > 0,
			sidebarOpen,
			showSnoozed: !attentionFolds && showSnoozed.current,
			focus: focus.current,
			theme: theme.current,
			sections,
			newWorkspace,
			open: (id) => void goto(resolve('/workspaces/[id]', { id })),
			step: stepWorkspace,
			addRepository: () => adding?.start(),
			openArchive: () => void goto(resolve('/archive')),
			openSettings,
			toggleSidebar,
			filterRepositories: async () => {
				if (!sidebarOpen) {
					toggleSidebar();
					// Opening a modal dismisses existing popovers. Show the picker afterwards.
					await tick();
				}
				repositoryPickerOpen = true;
			},
			toggleShowSnoozed: () => {
				showSnoozed.current = attentionFolds ? true : !showSnoozed.current;
				attentionFolds = undefined;
			},
			setFocus: (repo) => {
				focus.current = repo;
				// showing a repository alone is only seen in the sidebar
				if (repo && !sidebarOpen) toggleSidebar();
			},
			setTheme: (next) => (theme.current = next)
		})
	);

	function resize(event: PointerEvent & { currentTarget: HTMLElement }) {
		const handle = event.currentTarget;
		event.preventDefault();
		handle.setPointerCapture(event.pointerId);
		const move = ({ clientX }: PointerEvent) =>
			(sidebar.current = { ...sidebar.current, width: clampWidth(clientX) });
		handle.addEventListener('pointermove', move);
		handle.addEventListener('pointerup', () => handle.removeEventListener('pointermove', move), {
			once: true
		});
	}

	function nudge(event: KeyboardEvent) {
		const step = { ArrowLeft: -16, ArrowRight: 16 }[event.key];
		if (!step) return;
		event.preventDefault();
		sidebar.current = {
			...sidebar.current,
			width: clampWidth(clampWidth(sidebar.current.width) + step)
		};
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>Geordi</title>
</svelte:head>

<!-- sending an agent off to work is when to ask for leave to tell when it is done -->
<svelte:window
	onsubmitcapture={() => ask()}
	onkeydown={(event) => {
		if (event.defaultPrevented) return;
		if (!pressed(event, 'commands')) return void runShortcut(event, commandList);
		event.preventDefault();
		if (!event.repeat) showCommands(!commands);
	}}
/>
<!-- the desktop app's "Settings…" menu item asks for them this way -->
<svelte:document
	{@attach (document) => {
		const open = () => openSettings();
		document.addEventListener('geordi:settings', open);
		return () => document.removeEventListener('geordi:settings', open);
	}}
/>

<!-- Reserve the toggle's place in the page header when the sidebar is hidden. -->
{#snippet lead()}
	<div class="hidden shrink-0 items-center pl-8 md:flex mac:pl-25">
		<ConnectionIndicator {lost} />
	</div>
{/snippet}

<!-- a workspace's sign in a palette: its repository's picture, as in the sidebar -->
{#snippet repoPicture(repo: { id: string; name: string })}
	<RepoIcon id={repo.id} name={repo.name} small />
{/snippet}

{#snippet logo()}
	<a href={resolve('/')} class="flex min-w-0 items-center gap-2.5" aria-label="Geordi home">
		<Logo />
		<span class="truncate heading">Geordi</span>
	</a>
{/snippet}

{#snippet navigation()}
	<div class="flex h-14 shrink-0 items-center pl-16 window-drag">
		<span class="contents desktop:hidden">{@render logo()}</span>
	</div>

	<!-- a sheet like the ones beside it: what there is to work on, and the settings below -->
	<div class="mb-2 ml-2 flex min-h-0 flex-1">
		<Sidebar
			{list}
			bind:attentionFolds
			{lost}
			nav={nav.current}
			{previews}
			path={page.url.pathname}
			{folded}
			bind:repoOrder={() => repoOrder.current, (next) => (repoOrder.current = next)}
			bind:order={() => workspaceOrder.current, (next) => (workspaceOrder.current = next)}
			{focus}
			bind:showSnoozed={() => showSnoozed.current, (value) => (showSnoozed.current = value)}
			bind:repositoryPickerOpen
		/>
	</div>
{/snippet}

<div class="flex min-h-dvh">
	{#if !compact && (docked || visibleSidebar.current > 0)}
		{@const width = clampWidth(sidebar.current.width)}
		<aside
			class="sticky top-0 hidden h-dvh shrink-0 flex-col bg-frame md:flex"
			style:width="{width}px"
			style:margin-left="{(visibleSidebar.current - 1) * width}px"
			inert={!docked}
		>
			{@render navigation()}
			<!-- A focusable separator is a widget (a splitter), which the a11y check doesn't know. -->
			<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
			<div
				role="separator"
				tabindex="0"
				aria-orientation="vertical"
				aria-label="Resize the sidebar"
				aria-valuemin={240}
				aria-valuemax={maxWidth}
				aria-valuenow={clampWidth(sidebar.current.width)}
				onpointerdown={resize}
				onkeydown={nudge}
				class="absolute top-14 -right-2 bottom-2 z-10 w-2 cursor-col-resize touch-none select-none after:absolute after:inset-y-0 after:left-1/2 after:w-px focus-visible:after:bg-accent"
			></div>
		</aside>
	{/if}

	<div class="flex min-w-0 flex-1 flex-col">
		<header class="flex h-14 items-center gap-4 bg-frame pr-4 pl-16 md:hidden">
			{@render logo()}
			<ConnectionIndicator {lost} />
			<Button
				variant="ghost"
				icon="icon-[lucide--settings]"
				label="Settings"
				class="ml-auto"
				onclick={() => openSettings()}
			/>
		</header>
		{@render children()}
	</div>
</div>
<!--
	After everything it lies over: the desktop app works out what the window is dragged by
	(`window-drag`) in document order, so a bar that came later would take the toggle's clicks.
-->
<SidebarToggle open={docked} onclick={toggleSidebar} />

<Dialog
	placement="left"
	label="Workspace navigation"
	bind:open={
		() => compact && overlay,
		(open) => {
			if (!open) closeOverlay();
		}
	}
>
	<div class="flex h-dvh flex-col pr-2">
		{@render navigation()}
		<SidebarToggle open onclick={closeOverlay} />
	</div>
</Dialog>

<ContextMenu />
<CommandPalette
	bind:open={() => commands, showCommands}
	label="Go to a workspace, or do something"
	placeholder="Workspaces and commands…"
	items={commandList}
	picture={repoPicture}
/>
<AddRepository
	bind:this={adding}
	onadded={({ id }) => goto(resolve(`/?repo=${encodeURIComponent(id)}`))}
/>
<ArchiveConfirm asking={archiving.asking} />

<ReleaseConfirm asking={releaseReview.asking} />
