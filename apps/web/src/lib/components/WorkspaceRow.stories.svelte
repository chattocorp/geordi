<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import { expect, fn, waitFor, within } from 'storybook/test';
	import { standingOf, actionsFor } from '@geordi/ui/actions';
	import Badge from '@geordi/ui/Badge.svelte';
	import WorkspaceRow from '@geordi/ui/WorkspaceRow.svelte';

	/** Another test can leave the mouse over the story, and a row under it opens its controls. */
	function ignorePointer(canvas: HTMLElement) {
		canvas.style.pointerEvents = 'none';
		return () => canvas.style.removeProperty('pointer-events');
	}

	const { Story } = defineMeta({ title: 'Geordi/Workspace row', component: WorkspaceRow });

	const checking = {
		changes: { files: [], uncommitted: 0, unpushed: 0 },
		upstream: {
			forge: 'github',
			repo: 'acme/widgets',
			repoUrl: null,
			branch: 'release',
			pushed: true,
			createUrl: null,
			pull: {
				number: '42',
				title: 'Release notes',
				url: null,
				state: 'open',
				draft: false,
				base: 'main',
				review: null,
				checks: {
					state: 'pending',
					total: 3,
					failed: 0,
					url: null,
					counts: { pending: 1, passed: 2, failed: 0, skipped: 0 }
				},
				autoMerge: { enabled: true, canEnable: false, canDisable: true }
			}
		}
	} satisfies Parameters<typeof standingOf>[0];

	const optionalChecks = {
		...checking,
		upstream: {
			...checking.upstream,
			pull: {
				...checking.upstream.pull,
				checks: { ...checking.upstream.pull.checks, optionalChecksRunning: true },
				autoMerge: { ...checking.upstream.pull.autoMerge, enabled: false }
			}
		}
	} satisfies Parameters<typeof standingOf>[0];

	/** A goal with several pull requests under it (FDR-024): how many have merged. */
	const goal = (done: number, of: number) => ({
		label: `${done} of ${of} merged`,
		tone: 'neutral' as const,
		icon: 'icon-[lucide--git-merge]',
		merged: { done, of }
	});
</script>

<Story
	name="Demo rows without navigation"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('img', { name: 'Working' })).toBeVisible();
		await expect(canvas.getByRole('img', { name: 'Waiting for your answer' })).toBeVisible();
		await expect(canvas.getByRole('img', { name: 'Checks: 1 running, 2 passed' })).toBeVisible();
		await expect(canvas.queryByRole('link')).toBeNull();
		await expect(canvas.queryByRole('button')).toBeNull();
	}}
>
	<div class="w-64 space-y-px sheet-quiet p-2">
		<WorkspaceRow title="Edit the login form" working />
		<WorkspaceRow title="Choose a page" asking unread />
		<WorkspaceRow
			title="Return people after sign-in"
			current
			standing={{
				label: 'Checks running',
				tone: 'neutral',
				icon: 'icon-[lucide--circle-dashed]',
				checks: { pending: 1, passed: 2, skipped: 0, failed: 0 }
			}}
		/>
	</div>
</Story>

<Story
	name="Locked"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		// in the status slot, only while there is no other status to show
		const locks = canvas.getAllByRole('img', { name: "Locked: can't be archived" });
		await expect(locks).toHaveLength(1);
		await expect(locks[0].closest('.item')).toHaveTextContent('Scratchpad');
	}}
>
	<div class="w-64 space-y-px sheet-quiet p-2">
		<WorkspaceRow title="Scratchpad" href="#scratch" locked />
		<WorkspaceRow title="Notes" href="#notes" locked working />
		<WorkspaceRow
			title="Release train"
			href="#release"
			locked
			standing={standingOf(checking)}
			actions={actionsFor({ ...checking, locked: true })}
		/>
	</div>
</Story>

<!-- a long title is cut short (the sidebar), or wraps (`wrap`): its sign, count and standing then stay on the first line -->
<Story name="Long titles" asChild>
	<div class="w-80 space-y-px sheet-quiet p-2">
		<WorkspaceRow title="Short title" href="#short" working />
		<WorkspaceRow
			title="Look: voxels that remember their faces (dual contouring: true flat faces and sharp edges)"
			href="#long"
			wrap
			fold={{ count: 4, folded: true, toggle: () => {} }}
			standing={standingOf(checking)}
		/>
		<WorkspaceRow
			title="Look: stacked plates (layered plan-view outlines extruded with bevels)"
			href="#child"
			parentHref="#parent"
			parentTitle="Short title"
			wrap
		/>
		<WorkspaceRow
			title="Look: a long title that is cut short, as in the sidebar, where every row is one line"
			href="#cut"
			standing={standingOf(checking)}
		/>
	</div>
</Story>

<Story
	name="Snoozed"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const title = canvas.getByText('Explore a more compact sidebar');
		const moon = within(title.closest('.item')!).getByRole('img', { name: 'Snoozed' });
		await expect(moon).toBeVisible();
		await expect(getComputedStyle(moon).color).toBe(getComputedStyle(title).color);
		await expect(title.getBoundingClientRect().right).toBeLessThanOrEqual(
			moon.getBoundingClientRect().left
		);
	}}
>
	<div class="w-64 space-y-px sheet-quiet p-2">
		<WorkspaceRow title="Active" href="#active" />
		<WorkspaceRow title="Explore a more compact sidebar" href="#monday" snoozed working />
		<WorkspaceRow title="Someday" href="#someday" snoozed />
		<WorkspaceRow title="Someday, unread" href="#unread" snoozed unread />
		<WorkspaceRow title="Someday, on screen" href="#current" snoozed current />
	</div>
</Story>

<Story name="Nested" asChild>
	<div class="w-64 space-y-px sheet-quiet p-2">
		<WorkspaceRow title="Plan the 0.7 release" href="#parent" />
		<WorkspaceRow
			title="Bump the protocol"
			href="#child"
			parentHref="#parent"
			parentTitle="Plan the 0.7 release"
			fold={{ count: 1, folded: false, toggle: () => {} }}
		/>
		<div class="ms-3">
			<WorkspaceRow
				title="Pick the release highlights"
				href="#grandchild"
				parentHref="#child"
				parentTitle="Bump the protocol"
			/>
		</div>
	</div>
</Story>

<Story
	name="Workspace activity"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		for (const name of ['Merging pull request', 'Fixing checks', 'Archiving']) {
			const status = canvas.getByRole('img', { name });
			await expect(status).toBeVisible();
			await expect(status.firstElementChild).toHaveClass('icon-[lucide--refresh-cw]');
		}
		await expect(canvas.getAllByRole('img', { name: 'Working' })).toHaveLength(2);
		await expect(canvas.getByRole('img', { name: 'Syncing branch' })).toBeVisible();
		await expect(canvas.queryByRole('img', { name: 'Ready to merge' })).toBeNull();
		await expect(canvas.queryByRole('button')).toBeNull();
	}}
>
	<div class="w-64 sheet-quiet p-2">
		<WorkspaceRow
			title="Branding cleanup"
			progress="merge-pull"
			standing={{ label: 'Ready to merge', tone: 'ok', icon: 'icon-[lucide--circle-check]' }}
			actions={[{ id: 'merge-pull', label: 'Merge PR', icon: 'icon-[lucide--merge]' }]}
			onaction={fn()}
		/>
		<WorkspaceRow title="Repair failing CI" progress="fix-checks" />
		<WorkspaceRow title="Retire the old importer" leaving />
		<WorkspaceRow title="Explore the event log" working />
		<WorkspaceRow title="Resolve incoming changes" working progress="merge-upstream" />
		<WorkspaceRow title="Sync a clean branch" progress="merge-upstream" />
	</div>
</Story>

<Story
	name="Open agent question"
	asChild
	play={async ({ canvasElement }) => {
		const link = within(canvasElement).getByRole('link', { name: 'Open agent question' });
		await expect(link).toHaveAttribute('href', '/workspaces/login?question');
		const passive = within(canvasElement).getByRole('img', { name: 'Working' });
		await expect(getComputedStyle(passive).cursor).not.toBe('pointer');
		await expect(passive.closest('a, button')).toBeNull();
		await expect(link).toHaveStyle({ cursor: 'pointer' });
		await expect(getComputedStyle(link).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
		const height = link.getBoundingClientRect().height;
		await expect(link.getBoundingClientRect().width).toBe(height);
		link.focus();
		await waitFor(() => expect(link.getBoundingClientRect().width).toBeGreaterThan(height));
	}}
>
	<div class="w-64 sheet-quiet p-2">
		<WorkspaceRow title="Edit the login form" working />
		<WorkspaceRow title="Choose a page" asking href="/workspaces/login" />
	</div>
</Story>

<Story
	name="Question folded under a row"
	asChild
	play={async ({ canvasElement }) => {
		const link = within(canvasElement).getByRole('link', { name: 'Open agent question' });
		await expect(link).toHaveAttribute('href', '/workspaces/child?question');
		// others are still at work
		const restore = ignorePointer(canvasElement);
		await waitFor(() =>
			expect(within(canvasElement).getByRole('img', { name: 'Working' })).toBeVisible()
		);
		restore();
	}}
>
	<div class="w-64 sheet-quiet p-2">
		<WorkspaceRow
			title="Plan the release"
			href="/workspaces/parent"
			working
			asking="/workspaces/child"
			fold={{ count: 2, folded: true, toggle: () => {} }}
		/>
	</div>
</Story>

<!-- As wide as a goal in the narrowest sidebar: the title stays and nothing overlaps, also
     while the question's link is open. -->
<Story
	name="Question while others work in a narrow row"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const link = canvas.getByRole('link', { name: 'Open agent question' });
		const restore = ignorePointer(canvasElement);
		await waitFor(() => expect(canvas.getByRole('img', { name: 'Working' })).toBeVisible());
		const closed = link.getBoundingClientRect().width;
		// anywhere in the row opens it
		canvas.getByRole('link', { name: 'Clean up the release' }).focus();
		await waitFor(() => expect(link.getBoundingClientRect().width).toBeGreaterThan(closed));
		await Promise.all(link.getAnimations({ subtree: true }).map(({ finished }) => finished));
		const box = (element: Element) => element.getBoundingClientRect();
		const row = canvasElement.querySelector('[data-outline-row]')!;
		const title = box(canvas.getByText('Clean up the release'));
		const badge = box(canvas.getByRole('link', { name: '#1234' }));
		await expect(title.width).toBeGreaterThan(0);
		await expect(badge.left).toBeGreaterThanOrEqual(title.right);
		await expect(box(link).right).toBeLessThanOrEqual(box(row).right);
		restore();
	}}
>
	<div class="w-50">
		{#snippet pull()}
			<Badge href="#pull">#1234</Badge>
		{/snippet}
		<WorkspaceRow
			title="Clean up the release"
			href="/workspaces/cleanup"
			beforeStanding={pull}
			asking
			working
			snoozed
		/>
	</div>
</Story>

<Story
	name="Checks running with auto-merge enabled"
	asChild
	play={async ({ canvasElement }) => {
		await expect(
			within(canvasElement).getByRole('img', {
				name: 'Checks: 1 running, 2 passed · merges automatically'
			})
		).toBeVisible();
	}}
>
	<div class="w-80 sheet-quiet p-2">
		<WorkspaceRow
			title="Chatto 0.6 beta readiness"
			current
			standing={standingOf(checking)}
			actions={actionsFor(checking)}
			onaction={fn()}
		/>
	</div>
</Story>

<Story
	name="Merge while optional checks run"
	asChild
	play={async ({ canvasElement }) => {
		const merge = within(canvasElement).getByRole('button', { name: /Merge PR/ });
		await expect(merge).toHaveAttribute('title', 'Optional checks running');
		await expect(merge).toHaveClass('bg-sunken', 'text-muted');
		await expect(merge).toBeEnabled();
	}}
>
	<div class="w-80 sheet-quiet p-2">
		<WorkspaceRow
			title="Publish widgets"
			current
			standing={standingOf(optionalChecks)}
			actions={actionsFor(optionalChecks)}
			onaction={fn()}
		/>
	</div>
</Story>

<Story
	name="Goals with several pull requests"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getAllByRole('img', { name: '2 of 4 merged' })[0]).toBeVisible();
		await expect(canvas.getAllByRole('img', { name: '1 of 2 merged' })[0]).toBeVisible();
	}}
>
	<div class="w-80 space-y-px sheet-quiet p-2">
		<WorkspaceRow title="Console organizations" current standing={goal(2, 4)} />
		<WorkspaceRow title="Billing settings" standing={goal(1, 2)} />
	</div>
</Story>
