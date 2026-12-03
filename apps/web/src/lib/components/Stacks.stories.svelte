<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, within } from 'storybook/test';
	import type { WorkspaceStanding } from '@geordi/ui/actions';
	import WorkspaceRow from '@geordi/ui/WorkspaceRow.svelte';

	/** A proposal (FDR-022): stacks of pull requests in the sidebar. Not wired to the app yet. */
	const { Story } = defineMeta({ title: 'Proposals/Stacks' });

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
	const checking: WorkspaceStanding = {
		label: 'Checks running',
		tone: 'neutral',
		icon: 'icon-[lucide--circle-dashed] motion-safe:animate-checks-spin',
		checks: { pending: 2, passed: 5, failed: 0, skipped: 0 }
	};
	/** How far the stack has landed, in the ring checks use: landed layers filled, the rest open. */
	const landing: WorkspaceStanding = {
		label: '2 of 4 landed',
		tone: 'neutral',
		icon: 'icon-[lucide--layers]',
		checks: { passed: 2, skipped: 2, pending: 0, failed: 0 }
	};
	const openBelow: WorkspaceStanding = {
		label: '2 pull requests open below',
		tone: 'neutral',
		icon: 'icon-[lucide--git-pull-request]'
	};

	/**
	 * A stack that forks: two layers on one base, drawn as `git log --graph` draws branches.
	 * Newest first; each row says which lane it is in, and which lanes pass it or join it.
	 */
	type GraphRow = {
		title: string;
		standing: WorkspaceStanding;
		working?: boolean;
		lane: 0 | 1;
		/** A layer above builds on this one, in its lane. */
		up: boolean;
		/** It builds on a layer below (not on the main branch). */
		down: boolean;
		/** Lanes that pass by this row. */
		through?: (0 | 1)[];
		/** Lanes that end here: the layer above in that lane builds on this one. */
		joins?: (0 | 1)[];
	};
	const forked: GraphRow[] = [
		{
			title: 'Invite members by email',
			standing: checking,
			working: true,
			lane: 0,
			up: false,
			down: true
		},
		{
			title: 'Billing settings page',
			standing: ready,
			lane: 1,
			up: false,
			down: true,
			through: [0]
		},
		{
			title: 'Dev server on its own port',
			standing: ready,
			lane: 0,
			up: true,
			down: true,
			through: [1]
		},
		{ title: 'Organization switcher', standing: ready, lane: 0, up: true, down: true, joins: [1] },
		{
			title: 'Organizations and server provisioning',
			standing: merged,
			lane: 0,
			up: true,
			down: false
		}
	];
	/** A straight stack: one lane, newest first, the bottom layer on the main branch. */
	const layers: GraphRow[] = [
		{
			title: 'Invite members by email',
			standing: checking,
			working: true,
			lane: 0,
			up: false,
			down: true
		},
		{ title: 'Dev server on its own port', standing: ready, lane: 0, up: true, down: true },
		{ title: 'Organization switcher', standing: merged, lane: 0, up: true, down: true },
		{
			title: 'Organizations and server provisioning',
			standing: merged,
			lane: 0,
			up: true,
			down: false
		}
	];
	const forkLanding: WorkspaceStanding = {
		...landing,
		label: '1 of 5 landed',
		checks: { passed: 1, skipped: 4, pending: 0, failed: 0 }
	};
	/** Where a lane runs, across the row's sign. */
	const x = (lane: 0 | 1) => (lane === 0 ? 4 : 12);
</script>

{#snippet graph(row: GraphRow)}
	<!-- the whole height of the row, and the gap below it, so that rows' lanes meet without overlapping -->
	<span aria-hidden="true" class="pointer-events-none absolute top-0 -bottom-px left-2 w-4">
		<svg class="size-full overflow-visible text-muted">
			{#each row.through ?? [] as lane (lane)}
				<line x1={x(lane)} x2={x(lane)} y1="0" y2="100%" stroke="currentColor" stroke-width="1" />
			{/each}
			{#if row.up}<line
					x1={x(row.lane)}
					x2={x(row.lane)}
					y1="0"
					y2="50%"
					stroke="currentColor"
					stroke-width="1"
				/>{/if}
			{#if row.down}<line
					x1={x(row.lane)}
					x2={x(row.lane)}
					y1="50%"
					y2="100%"
					stroke="currentColor"
					stroke-width="1"
				/>{/if}
			{#each row.joins ?? [] as lane (lane)}
				<line
					x1={x(lane)}
					x2={x(row.lane)}
					y1="0"
					y2="50%"
					stroke="currentColor"
					stroke-width="1"
				/>
			{/each}
			<circle
				cx={x(row.lane)}
				cy="50%"
				r="3.5"
				class={row.standing.tone === 'merged'
					? 'fill-current text-merged'
					: 'fill-sunken stroke-current text-muted'}
				stroke-width="1.5"
			/>
		</svg>
	</span>
{/snippet}

{#snippet sign()}<span class="block size-4"></span>{/snippet}

{#snippet repository(name: string)}
	<div class="flex h-7 items-center px-2 text-sm font-semibold text-muted">{name}</div>
{/snippet}

<Story
	name="A stack in the sidebar"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const stack = canvas.getByRole('group', { name: 'Stack: Console organizations' });
		await expect(within(stack).getAllByRole('listitem')).toHaveLength(4);
		await expect(within(stack).getByRole('img', { name: '2 of 4 landed' })).toBeVisible();
	}}
>
	<div class="w-80 sheet-quiet p-2">
		{@render repository('console')}
		<ul class="space-y-px">
			<li><WorkspaceRow title="Deploy to staging" href="#staging" /></li>
			<li>
				<!-- the stack: one sheet in the list, its layers in the order they build on each other -->
				<div
					role="group"
					aria-label="Stack: Console organizations"
					class="rounded-card bg-sunken p-1"
				>
					<WorkspaceRow
						title="Console organizations"
						href="#stack"
						current
						icon="icon-[lucide--layers] text-muted"
						standing={landing}
					/>
					<ol class="mt-px space-y-px">
						{#each layers as row (row.title)}
							<li class="relative">
								{@render graph(row)}
								<WorkspaceRow
									title={row.title}
									href="#{row.title}"
									standing={row.standing}
									working={row.working}
								>
									{#snippet icon()}{@render sign()}{/snippet}
								</WorkspaceRow>
							</li>
						{/each}
					</ol>
				</div>
			</li>
			<li><WorkspaceRow title="Billing with Stripe" href="#billing" /></li>
		</ul>
	</div>
</Story>

<Story
	name="A parent with open work below"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('img', { name: '2 pull requests open below' })).toBeVisible();
	}}
>
	<div class="w-80 sheet-quiet p-2">
		{@render repository('console')}
		<ul class="space-y-px">
			<!-- its own pull request merged, but subworkspaces (in its Children panel) still have work open -->
			<li>
				<WorkspaceRow title="Adopt Chatproto provisioning" href="#adopt" standing={openBelow} />
			</li>
			<li><WorkspaceRow title="Billing with Stripe" href="#billing" standing={merged} /></li>
		</ul>
	</div>
</Story>

<Story
	name="A stack that forks"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const stack = canvas.getByRole('group', { name: 'Stack: Console organizations' });
		await expect(within(stack).getAllByRole('listitem')).toHaveLength(5);
	}}
>
	<div class="w-80 sheet-quiet p-2">
		{@render repository('console')}
		<ul class="space-y-px">
			<li>
				<div
					role="group"
					aria-label="Stack: Console organizations"
					class="rounded-card bg-sunken p-1"
				>
					<WorkspaceRow
						title="Console organizations"
						href="#stack"
						icon="icon-[lucide--layers] text-muted"
						standing={forkLanding}
					/>
					<ol class="mt-px space-y-px">
						{#each forked as row (row.title)}
							<li class="relative">
								{@render graph(row)}
								<WorkspaceRow
									title={row.title}
									href="#{row.title}"
									standing={row.standing}
									working={row.working}
								>
									{#snippet icon()}{@render sign()}{/snippet}
								</WorkspaceRow>
							</li>
						{/each}
					</ol>
				</div>
			</li>
		</ul>
	</div>
</Story>
