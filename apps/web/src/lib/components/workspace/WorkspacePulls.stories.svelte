<script module lang="ts">
	import { expect, within } from 'storybook/test';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import type { Snippet } from 'svelte';
	import type { PullRequest } from '@geordi/protocol';
	import Markdown from '#lib/components/Markdown.svelte';
	import PullRequestPane from '@geordi/ui/PullRequestPane.svelte';
	import PullRequestTab from '@geordi/ui/PullRequestTab.svelte';
	import StatusIcon from '@geordi/ui/StatusIcon.svelte';
	import WorkspaceRow from '@geordi/ui/WorkspaceRow.svelte';
	import type { WorkspaceStanding } from '@geordi/ui/actions';

	/**
	 * A proposal: the pull request tab of a workspace whose agent opened several pull
	 * requests. One looks as today; several are listed above the one picked, on a rail where
	 * they build on each other. Not wired to the app.
	 */
	const { Story } = defineMeta({ title: 'Proposals/Pull requests of a workspace' });

	const checks = (passed: number, pending = 0, failed = 0): PullRequest['checks'] => ({
		state: failed ? 'failure' : pending ? 'pending' : 'success',
		total: passed + pending + failed,
		failed,
		counts: { passed, pending, failed, skipped: 0 },
		url: null
	});
	const pull = (number: string, title: string, rest: Partial<PullRequest> = {}): PullRequest => ({
		number,
		title,
		url: `https://github.com/chattocorp/console/pull/${number}`,
		state: 'open',
		draft: false,
		base: 'main',
		checks: checks(6),
		review: null,
		body: 'What it changes, and why.',
		...rest
	});

	/** Newest first. `on`: the pull request it builds on, where that is one of these. */
	type Row = { pull: PullRequest; on?: string };
	const stack: Row[] = [
		{
			pull: pull('4', 'Invite members by email', {
				base: 'feat/dev-any-port',
				checks: checks(4, 2)
			}),
			on: '3'
		},
		{ pull: pull('3', 'Dev server on its own port', { base: 'feat/org-switcher' }), on: '2' },
		{
			pull: pull('2', 'Organization switcher', {
				base: 'feat/server-provisioning',
				state: 'merged'
			}),
			on: '1'
		},
		{ pull: pull('1', 'Organizations and server provisioning', { state: 'merged' }) }
	];
	const apart: Row[] = [
		{ pull: pull('12', 'Billing settings page', { checks: checks(3, 0, 1) }) },
		{ pull: pull('11', 'Fix the slug check', { state: 'merged' }) }
	];

	const picked = $state({ stack: '4', apart: '12' });

	/** How a pull request stands, as one sign: what the sidebar would say of it alone. */
	function signOf({ state, checks }: PullRequest) {
		if (state === 'merged')
			return { tone: 'merged', icon: 'icon-[lucide--git-merge]', label: 'Merged' } as const;
		if (state === 'closed')
			return { tone: 'neutral', icon: 'icon-[lucide--circle-slash]', label: 'Closed' } as const;
		if (checks?.state === 'failure')
			return { tone: 'danger', icon: 'icon-[lucide--circle-x]', label: 'Checks failing' } as const;
		if (checks?.state === 'pending')
			return {
				tone: 'neutral',
				icon: 'icon-[lucide--circle-dashed]',
				label: 'Checks running'
			} as const;
		return { tone: 'ok', icon: 'icon-[lucide--circle-check]', label: 'Ready to merge' } as const;
	}

	/** In the sidebar: how far a workspace's pull requests have merged, as a ring in the merged colour. */
	const progress = (done: number, of: number): WorkspaceStanding => ({
		label: `${done} of ${of} merged`,
		tone: done === of ? 'merged' : 'neutral',
		icon: 'icon-[lucide--git-merge]',
		merged: { done, of }
	});
	const merged: WorkspaceStanding = {
		label: 'Merged',
		tone: 'merged',
		icon: 'icon-[lucide--git-merge]'
	};
	const ready: WorkspaceStanding = {
		label: 'Ready to merge',
		tone: 'ok',
		icon: 'icon-[lucide--circle-check]'
	};
</script>

{#snippet frame(tab: Snippet, body: Snippet)}
	<div class="w-96 sheet">
		<div class="pane-bar px-2">
			<span class="flex items-center gap-2 tab-active px-2 py-1">{@render tab()}</span>
		</div>
		{@render body()}
	</div>
{/snippet}

{#snippet details(pull: PullRequest)}
	<PullRequestPane {pull}>
		{#snippet description(text: string)}<Markdown {text} />{/snippet}
	</PullRequestPane>
{/snippet}

<!-- The rail: a dot for each, filled once merged; a line down to the one it builds on. -->
{#snippet rail(row: Row, index: number, rows: Row[])}
	{@const above = rows[index - 1]?.on === row.pull.number}
	{@const below = !!row.on && rows[index + 1]?.pull.number === row.on}
	<span aria-hidden="true" class="pointer-events-none absolute top-0 -bottom-px left-2 w-4">
		<svg class="size-full overflow-visible text-muted">
			{#if above}<line x1="8" x2="8" y1="0" y2="50%" stroke="currentColor" />{/if}
			{#if below}<line x1="8" x2="8" y1="50%" y2="100%" stroke="currentColor" />{/if}
			<circle
				cx="8"
				cy="50%"
				r="3.5"
				stroke-width="1.5"
				class={row.pull.state === 'merged'
					? 'fill-current text-merged'
					: 'fill-surface stroke-current text-muted'}
			/>
		</svg>
	</span>
{/snippet}

{#snippet list(rows: Row[], key: 'stack' | 'apart')}
	{@const current = rows.find((row) => row.pull.number === picked[key])!.pull}
	{@const merged = rows.filter((row) => row.pull.state === 'merged').length}
	{#snippet tab()}
		<PullRequestTab pull={current} />
		<span class="text-muted">{merged} of {rows.length} merged</span>
	{/snippet}
	{#snippet body()}
		<ul aria-label="Pull requests" class="space-y-px px-2 pt-2">
			{#each rows as row, index (row.pull.number)}
				{@const sign = signOf(row.pull)}
				<li class="relative">
					{@render rail(row, index, rows)}
					<button
						type="button"
						aria-current={row.pull.number === picked[key]}
						class={[
							'item w-full py-0.5 pr-1 pl-8 text-left',
							row.pull.number === picked[key] && 'item-active'
						]}
						onclick={() => (picked[key] = row.pull.number)}
					>
						<span class="shrink-0 text-muted tabular-nums">#{row.pull.number}</span>
						<span class="min-w-0 flex-1 truncate">{row.pull.title}</span>
						<StatusIcon tone={sign.tone} label={sign.label}>
							<span class={['size-4', sign.icon]}></span>
						</StatusIcon>
					</button>
				</li>
			{/each}
		</ul>
		{#key current.number}{@render details(current)}{/key}
	{/snippet}
	{@render frame(tab, body)}
{/snippet}

<Story name="One pull request, as today" asChild>
	{#snippet tab()}<PullRequestTab pull={stack[0].pull} />{/snippet}
	{#snippet body()}{@render details({ ...stack[0].pull, base: 'main' })}{/snippet}
	{@render frame(tab, body)}
</Story>

<Story
	name="Four that build on each other"
	asChild
	play={async ({ canvasElement, userEvent }) => {
		const canvas = within(canvasElement);
		const rows = within(canvas.getByRole('list', { name: 'Pull requests' })).getAllByRole('button');
		await expect(rows).toHaveLength(4);
		await expect(canvas.getByText('2 of 4 merged')).toBeVisible();
		await userEvent.click(rows[3]);
		await expect(
			canvas.getByRole('heading', { name: 'Organizations and server provisioning' })
		).toBeVisible();
		await userEvent.click(rows[0]);
		rows[0].blur();
	}}
>
	{@render list(stack, 'stack')}
</Story>

<Story name="Two side by side" asChild>
	{@render list(apart, 'apart')}
</Story>

<Story
	name="In the sidebar"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getAllByRole('img', { name: '2 of 4 merged' })[0]).toBeVisible();
		await expect(canvas.getAllByRole('img', { name: '1 of 2 merged' })[0]).toBeVisible();
	}}
>
	<div class="w-80 sheet-quiet p-2">
		<div class="flex h-7 items-center px-2 text-sm font-semibold text-muted">console</div>
		<ul class="space-y-px">
			<!-- one pull request: as today -->
			<li><WorkspaceRow title="Deploy to staging" href="#staging" standing={ready} /></li>
			<!-- several: how many have merged; Merged only once all have -->
			<li>
				<WorkspaceRow
					title="Console organizations"
					href="#stack"
					current
					standing={progress(2, 4)}
				/>
			</li>
			<li><WorkspaceRow title="Billing settings" href="#billing" standing={progress(1, 2)} /></li>
			<li><WorkspaceRow title="Fix the slug check" href="#slug" standing={merged} /></li>
		</ul>
	</div>
</Story>
