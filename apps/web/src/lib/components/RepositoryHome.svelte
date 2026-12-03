<script lang="ts">
	import Disclosure from '@geordi/ui/Disclosure.svelte';
	import Loading from '@geordi/ui/Loading.svelte';
	import WorkspaceRow from '@geordi/ui/WorkspaceRow.svelte';
	import type { RepositoryItem } from '@geordi/upstream';
	import type { WorkspaceStanding } from '@geordi/ui/actions';
	import RepositoryItemRow from './RepositoryItemRow.svelte';
	import { snoozeLabel, type SnoozedUntil } from '#lib/snooze.ts';
	import type { RepositoryHome } from '#lib/server/repository-home.ts';

	type Workspace = {
		id: string;
		title: string;
		href: string;
		working: boolean;
		standing: WorkspaceStanding | null;
		/** Put aside: listed apart, folded away. */
		snoozedUntil?: SnoozedUntil;
	};

	/**
	 * A repository's home page, below its tabs (FDR-013): what needs the person upstream, what
	 * waits on others, their drafts and the newest issues; beside them,
	 * the repository's workspaces. What it has not heard yet, or could not, it says quietly.
	 */
	let {
		home,
		workspaces,
		newWorkspace,
		workspaceOf,
		hrefOf,
		startFrom,
		onretry,
		now = Date.now()
	}: {
		home: RepositoryHome | undefined;
		workspaces: Workspace[];
		/** Where to start a workspace in the repository. */
		newWorkspace: string;
		/** The workspace whose pull request an item is, if any. */
		workspaceOf: (item: RepositoryItem) => string | undefined;
		/** Where an item opens. */
		hrefOf: (item: RepositoryItem) => string;
		/** Where to start a workspace on an issue. */
		startFrom: (issue: RepositoryItem) => string;
		onretry?: () => void;
		now?: number;
	} = $props();

	const overview = $derived(home?.overview);
	const available = $derived(workspaces.filter((workspace) => workspace.snoozedUntil == null));
	const snoozed = $derived(workspaces.filter((workspace) => workspace.snoozedUntil != null));
</script>

{#snippet workspaceRows(list: Workspace[])}
	{#if list.length}
		<ul class="space-y-px">
			{#each list as workspace (workspace.id)}
				<li>
					<WorkspaceRow
						title={workspace.title}
						href={workspace.href}
						working={workspace.working}
						standing={workspace.standing}
						snoozed={workspace.snoozedUntil == null
							? undefined
							: snoozeLabel(workspace.snoozedUntil)}
					/>
				</li>
			{/each}
		</ul>
	{/if}
{/snippet}

{#snippet rows(items: RepositoryItem[])}
	<ul class="card-list">
		{#each items as item (item.kind + item.number)}
			<RepositoryItemRow
				{item}
				href={hrefOf(item)}
				{now}
				workspace={workspaceOf(item)}
				start={item.kind === 'issue' ? startFrom(item) : undefined}
			/>
		{/each}
	</ul>
{/snippet}

{#snippet folded(title: string, items: RepositoryItem[])}
	{#if items.length}
		<Disclosure summaryClass="label cursor-pointer py-1 hover:text-ink">
			{#snippet heading()}{title}
				<span class="font-normal text-faint">{items.length}</span>{/snippet}
			<div class="pt-2">{@render rows(items)}</div>
		</Disclosure>
	{/if}
{/snippet}

<div class="grid gap-8 lg:grid-cols-3">
	<div class="min-w-0 space-y-6 lg:col-span-2">
		{#if overview}
			{#if overview.viewer}
				<section class="space-y-2">
					<h2 class="label">Needs you</h2>
					{#if overview.needsYou.length}
						{@render rows(overview.needsYou)}
					{:else}
						<p class="text-sm text-muted">Nothing needs you here right now.</p>
					{/if}
				</section>
				{@render folded('Waiting on others', overview.waiting)}
				{@render folded('Your drafts', overview.drafts)}
			{:else if overview.openPulls.length}
				<section class="space-y-2">
					<h2 class="label">Open pull requests</h2>
					{@render rows(overview.openPulls)}
				</section>
			{/if}
			{#if overview.newIssues.length}
				<section class="space-y-2">
					<h2 class="label">New issues</h2>
					{@render rows(overview.newIssues)}
				</section>
			{/if}
		{:else if !home?.problem}
			<!-- where what needs you will be -->
			<div class="card"><Loading label="Looking upstream…" /></div>
		{/if}

		{#if home?.problem}
			<p class="flex items-center gap-2 text-sm text-muted" role="status">
				<span class="icon-[lucide--cloud-off] size-4 shrink-0"></span>
				<span class="min-w-0">
					{overview ? `Could not look again: ${home.problem}` : home.problem}
					{#if onretry && !home.looking}<button class="quiet-action" onclick={onretry}>
							Try again
						</button>{/if}
				</span>
			</p>
		{/if}
	</div>

	<aside class="min-w-0 space-y-4">
		<section class="space-y-2">
			<h2 class="label">Workspaces</h2>
			{@render workspaceRows(available)}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by the caller -->
			<a href={newWorkspace} class="item gap-2 px-2 py-1.5">
				<span class="icon-[lucide--plus] size-4 shrink-0"></span>New workspace
			</a>
		</section>
		{#if snoozed.length}
			<Disclosure summaryClass="label cursor-pointer py-1 hover:text-ink">
				{#snippet heading()}Snoozed <span class="font-normal text-faint">
						{snoozed.length}
					</span>{/snippet}
				<div class="pt-2">{@render workspaceRows(snoozed)}</div>
			</Disclosure>
		{/if}
	</aside>
</div>
