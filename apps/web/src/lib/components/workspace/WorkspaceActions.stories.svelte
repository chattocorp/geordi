<script module lang="ts">
	import type { ComponentProps } from 'svelte';
	import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import type { PullRequest, Upstream } from '@geordi/protocol';
	import { ARCHIVE, CARRY_ON, CLOSED, MERGED, actionsFor, standingOf } from '@geordi/ui/actions';
	import Outline from '@geordi/ui/Outline.svelte';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import WorkspaceActions from '@geordi/ui/WorkspaceActions.svelte';

	const { Story } = defineMeta({ title: 'Geordi/Workspace actions', component: WorkspaceActions });

	const file = { path: 'a.txt', status: 'modified' as const, added: 1, removed: 0 };
	const upstream = (pull: Partial<PullRequest> | null): Upstream => ({
		forge: 'github',
		repo: 'acme/widgets',
		repoUrl: null,
		branch: 'geordi/abc',
		pushed: true,
		createUrl: null,
		pull: pull && {
			number: '42',
			title: 'Add the thing',
			url: null,
			state: 'open',
			draft: false,
			base: 'main',
			checks: { state: 'success', total: 3, failed: 0, url: null },
			review: null,
			...pull
		}
	});
	const pushed = { files: [file], uncommitted: 0, unpushed: 0 };
	const dirty = { files: [file], uncommitted: 1, unpushed: 0 };
	const failing = { state: 'failure', total: 3, failed: 1, url: null } as const;

	const onopenpull = fn();
	const onaction = () => {};
</script>

{#snippet bar(
	state: Parameters<typeof actionsFor>[0],
	activity: Pick<
		ComponentProps<typeof WorkspaceActions>,
		'pending' | 'askingIn' | 'compact' | 'unreachable' | 'fill'
	> = {}
)}
	{@const pull = state.upstream?.pull}
	<WorkspaceActions
		standing={standingOf(state)}
		pull={!activity.fill && pull
			? { number: pull.number, url: 'https://example.com/pull/42' }
			: null}
		actions={actionsFor(state)}
		{...activity}
		{onopenpull}
		{onaction}
	/>
{/snippet}

<!-- Each story is a state a workspace can be in; the bar is what `standingOf` and `actionsFor` make of it. -->
<Story
	name="Creating PR with uncommitted changes"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.queryByText('Working')).not.toBeInTheDocument();
		await expect(canvas.getByText('Uncommitted changes')).toBeVisible();
		const create = canvas.getByRole('button', { name: /Create PR/ });
		await expect(create).toBeDisabled();
		await expect(within(create).getByRole('img', { name: 'Under way' })).toHaveClass(
			'icon-[lucide--refresh-cw]'
		);
	}}
>
	{@render bar({ changes: dirty, upstream: upstream(null) }, { pending: ['create-pull'] })}
</Story>

<Story
	name="Committed work on a forge that is not set up"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const link = canvas.getByRole('link', { name: 'Forge not set up' });
		await expect(link).toHaveAttribute('title', expect.stringContaining('git.example.com'));
		await expect(canvas.queryByRole('button')).not.toBeInTheDocument();
	}}
>
	{@render bar({
		changes: { ...pushed, unpushed: null, unknownForge: 'git.example.com' },
		upstream: null
	})}
</Story>

<Story
	name="Pushed branch awaiting a pull request"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('button', { name: 'Create PR' })).toBeVisible();
		await expect(canvas.getByText('Branch pushed')).toBeVisible();
	}}
>
	{@render bar({ changes: pushed, upstream: upstream(null) })}
</Story>

<Story
	name="Draft pull request"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		onopenpull.mockClear();
		await userEvent.click(canvas.getByRole('button', { name: '#42' }));
		await expect(onopenpull).toHaveBeenCalledOnce();
		const external = canvas.getByRole('link', { name: 'Open pull request #42 in browser' });
		await expect(external).toHaveAttribute('href', 'https://example.com/pull/42');
		await expect(external).toHaveAttribute('target', '_blank');
		const label = canvas.getByText('#42');
		const centerY = (element: Element) => {
			const { top, height } = element.getBoundingClientRect();
			return top + height / 2;
		};
		await expect(centerY(label.previousElementSibling!)).toBeCloseTo(centerY(label));
		await expect(centerY(external.firstElementChild!)).toBeCloseTo(centerY(label));
	}}
>
	{@render bar({ changes: pushed, upstream: upstream({ draft: true }) })}
</Story>

<Story
	name="Draft behind base branch"
	asChild
	play={async ({ canvas }) => {
		await expect(canvas.getByText('Draft')).toBeVisible();
		await expect(canvas.getByRole('button', { name: 'Sync 1 incoming commit' })).toBeVisible();
		await expect(canvas.getByRole('button', { name: 'Ready for review' })).toBeVisible();
	}}
>
	<div class="w-136">
		{@render bar(
			{
				changes: { ...pushed, incoming: { branch: 'origin/main', commits: 1 } },
				upstream: upstream({ draft: true })
			},
			{ fill: true }
		)}
	</div>
</Story>

<Story
	name="Marking draft ready for review"
	asChild
	play={async ({ canvasElement }) => {
		await expect(
			within(canvasElement).getByRole('button', { name: /Ready for review/ })
		).toBeDisabled();
	}}
>
	{@render bar(
		{ changes: pushed, upstream: upstream({ draft: true }) },
		{ pending: ['ready-for-review'] }
	)}
</Story>

<Story name="Ready to merge" asChild>
	{@render bar({ changes: pushed, upstream: upstream({}) })}
</Story>

<Story
	name="Merge blocked by rules"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText('Merge blocked')).toBeVisible();
		await expect(canvas.queryByRole('button', { name: /Merge PR/ })).toBeNull();
	}}
>
	{@render bar({ changes: pushed, upstream: upstream({ blocked: 'rules' }) })}
</Story>

<Story name="Behind base branch, which must be up to date" asChild>
	{@render bar({
		changes: { ...pushed, incoming: { branch: 'refs/remotes/origin/main', commits: 3 } },
		upstream: upstream({ blocked: 'behind' })
	})}
</Story>

<Story
	name="Waiting for merged standing"
	asChild
	play={async ({ canvasElement }) => {
		await expect(within(canvasElement).getByRole('button', { name: /Merge PR/ })).toBeDisabled();
	}}
>
	{@render bar({ changes: pushed, upstream: upstream({}) }, { pending: ['merge-pull'] })}
</Story>

<Story
	name="Failing checks with sync"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('button', { name: 'Sync 1 incoming commit' })).toBeVisible();
		await expect(canvas.getByRole('button', { name: 'Fix errors' })).toHaveStyle({
			color: getComputedStyle(canvas.getByText('Checks failing')).color
		});
	}}
>
	{@render bar({
		changes: { ...pushed, incoming: { branch: 'refs/remotes/origin/main', commits: 1 } },
		upstream: upstream({ checks: failing })
	})}
</Story>

<Story name="Blocked three ways" asChild>
	{@render bar({
		changes: dirty,
		upstream: upstream({ checks: failing, review: 'changes_requested' })
	})}
</Story>

<Story
	name="Conflicts with its base"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('button', { name: 'Resolve conflicts' })).toHaveStyle({
			color: getComputedStyle(canvas.getByText('Conflicts')).color
		});
	}}
>
	{@render bar({ changes: pushed, upstream: upstream({ conflicts: true }) })}
</Story>

<Story
	name="Turn failed"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('button', { name: 'Retry' })).toHaveStyle({
			color: getComputedStyle(canvas.getByText('Turn failed')).color
		});
	}}
>
	{@render bar({ changes: dirty, upstream: upstream(null), failed: true })}
</Story>

<Story name="Asked for, not done yet" asChild>
	{@render bar(
		{ changes: pushed, upstream: upstream({ checks: failing }) },
		{ pending: ['fix-checks'] }
	)}
</Story>

<Story name="Checks running" asChild>
	{@render bar({
		changes: pushed,
		upstream: upstream({ checks: { state: 'pending', total: 3, failed: 0, url: null } })
	})}
</Story>

<Story name="Checking" asChild>
	<WorkspaceActions
		standing={{
			label: 'Checking…',
			tone: 'neutral',
			icon: 'icon-[lucide--circle-dashed] motion-safe:animate-checks-spin'
		}}
		actions={[]}
		{onopenpull}
		{onaction}
	/>
</Story>

<Story
	name="Clean workspace"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('button', { name: 'Archive' })).toBeEnabled();
		await expect(canvas.getByRole('group', { name: 'Next steps' })).toHaveClass('bg-sunken');
	}}
>
	{@render bar({
		changes: { files: [], uncommitted: 0, unpushed: null },
		upstream: upstream(null)
	})}
</Story>

<Story name="Merged" asChild>
	{@render bar({ changes: pushed, upstream: upstream({ state: 'merged' }) })}
</Story>

<Story
	name="Merged, with an agent at work"
	asChild
	play={async ({ canvasElement }) => {
		const button = within(canvasElement).getByRole('button', { name: /Continue$/ });
		await expect(button).toBeDisabled();
		await expect(button).toHaveAttribute('title', 'Continue once the agent is done');
	}}
>
	{@const state = { changes: pushed, upstream: upstream({ state: 'merged' }) } as const}
	<WorkspaceActions
		standing={standingOf(state)}
		pull={{ number: '42', url: 'https://example.com/pull/42' }}
		actions={actionsFor(state).map((action) =>
			action.id === 'continue'
				? { ...action, unavailable: 'Continue once the agent is done' }
				: action
		)}
		{onopenpull}
		{onaction}
	/>
</Story>

<Story
	name="Archiving"
	asChild
	play={async ({ canvasElement }) => {
		const button = within(canvasElement).getByRole('button', { name: /Archive$/ });
		await expect(button).toBeDisabled();
		await expect(button).toHaveAttribute('aria-busy', 'true');
	}}
>
	{@render bar(
		{ changes: pushed, upstream: upstream({ state: 'merged' }) },
		{ pending: ['archive'] }
	)}
</Story>

<Story
	name="Waiting for an answer"
	asChild
	play={async ({ canvasElement }) => {
		const link = within(canvasElement).getByRole('link', { name: 'Open agent question' });
		await expect(link).toHaveTextContent('Waiting for your answer');
		await expect(link).toHaveAttribute('href', '/workspaces/example?question');
	}}
>
	{@render bar({ changes: null, upstream: null }, { askingIn: '/workspaces/example' })}
</Story>

<Story
	name="Before the first result"
	asChild
	play={async ({ canvasElement }) => {
		await expect(
			within(canvasElement).queryByRole('group', { name: 'Next steps' })
		).not.toBeInTheDocument();
	}}
>
	<WorkspaceActions standing={null} actions={[]} {onopenpull} {onaction} />
</Story>

<Story name="Upstream commits available" asChild>
	{@render bar({
		changes: { ...pushed, incoming: { branch: 'refs/remotes/origin/main', commits: 3 } },
		upstream: upstream({})
	})}
</Story>

<Story name="Upstream commits with auto-merge enabled" asChild>
	{@render bar({
		changes: { ...pushed, incoming: { branch: 'refs/remotes/origin/main', commits: 2 } },
		upstream: upstream({
			checks: { state: 'pending', total: 3, failed: 0, url: null },
			autoMerge: { enabled: true, canEnable: false, canDisable: true }
		})
	})}
</Story>

<Story name="Merging upstream" asChild>
	{@render bar(
		{
			changes: { ...pushed, incoming: { branch: 'refs/remotes/origin/main', commits: 3 } },
			upstream: upstream(null)
		},
		{ pending: ['merge-upstream'] }
	)}
</Story>

<Story
	name="Work card width"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const card = canvas.getByRole('group', { name: 'Next steps' });
		const status = canvas.getByText('Behind base branch');
		const sync = canvas.getByRole('button', { name: 'Sync 3 incoming commits' });
		const archive = canvas.getByRole('button', { name: 'Archive' });
		const wrapper = card.parentElement!;
		try {
			for (const [width, showStatus, showLabels] of [
				[480, true, true],
				[320, false, true],
				[180, false, false],
				[480, true, true]
			] as const) {
				wrapper.style.width = width + 'px';
				await waitFor(() => {
					expect(status.offsetWidth > 1).toBe(showStatus);
					expect(within(sync).getByText('Sync').offsetWidth > 1).toBe(showLabels);
					expect(within(archive).getByText('Archive').offsetWidth > 1).toBe(showLabels);
					expect(card.scrollWidth).toBe(card.clientWidth);
					expect(card.clientHeight).toBeLessThan(sync.offsetHeight * 2);
				});
				// Let the browser finish delivering this resize before the next one.
				await new Promise(requestAnimationFrame);
			}
		} finally {
			wrapper.style.removeProperty('width');
		}
	}}
>
	{@const state = {
		changes: {
			files: [],
			uncommitted: 0,
			unpushed: 0,
			incoming: { branch: 'origin/main', commits: 3 }
		},
		upstream: null
	}}
	<WorkspaceActions fill standing={standingOf(state)} actions={actionsFor(state)} {onaction} />
</Story>

<!-- Buttons start at the same place in stacked cards, except beside a longer status. -->
<Story
	name="Stacked work cards"
	asChild
	play={async ({ canvas }) => {
		const starts = canvas
			.getAllByRole('group', { name: 'Actions' })
			.map((actions) => actions.getBoundingClientRect().left);
		const longer = starts.pop()!;
		for (const start of starts) await expect(start).toBeCloseTo(starts[0]);
		await expect(longer).toBeGreaterThan(starts[0]);
	}}
>
	<div class="flex w-136 flex-col gap-3">
		{@render bar({ changes: pushed, upstream: upstream({}) }, { fill: true })}
		{@render bar({ changes: pushed, upstream: upstream({ state: 'merged' }) }, { fill: true })}
		{@render bar({ changes: pushed, upstream: upstream({ state: 'closed' }) }, { fill: true })}
		{@render bar({ changes: pushed, upstream: upstream({ draft: true }) }, { fill: true })}
		{@render bar({ changes: pushed, upstream: upstream({ conflicts: true }) }, { fill: true })}
		{@render bar({ changes: pushed, upstream: upstream({ checks: failing }) }, { fill: true })}
		{@render bar(
			{
				changes: pushed,
				upstream: upstream({
					checks: { state: 'pending', total: 3, failed: 0, url: null },
					autoMerge: { enabled: false, canEnable: true, canDisable: false }
				})
			},
			{ fill: true }
		)}
		{@render bar(
			{
				changes: pushed,
				upstream: upstream({
					checks: { state: 'pending', total: 3, failed: 0, url: null, optionalChecksRunning: true }
				})
			},
			{ fill: true }
		)}
	</div>
</Story>

<Story
	name="Sync before Archive"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText('Behind base branch')).toBeVisible();
		const sync = canvas.getByRole('button', { name: 'Sync 1 incoming commit' });
		await expect(within(sync).getByText('1')).toHaveClass('opacity-60');
		await expect(canvas.getAllByRole('button')).toEqual([
			sync,
			canvas.getByRole('button', { name: 'Archive' })
		]);
	}}
>
	{@render bar({
		changes: {
			files: [],
			uncommitted: 0,
			unpushed: 0,
			incoming: { branch: 'refs/remotes/origin/main', commits: 1 }
		},
		upstream: null
	})}
</Story>

<Story
	name="Sync before Create PR"
	asChild
	play={async ({ canvasElement }) => {
		const buttons = within(canvasElement).getAllByRole('button');
		await expect(buttons[0]).toHaveAccessibleName('Sync 3 incoming commits');
		await expect(buttons[1]).toHaveAccessibleName('Create PR');
	}}
>
	{@render bar({
		changes: { ...dirty, incoming: { branch: 'refs/remotes/origin/main', commits: 3 } },
		upstream: upstream(null)
	})}
</Story>

<Story
	name="Auto-merge enabled"
	asChild
	play={async ({ canvasElement }) => {
		await expect(
			within(canvasElement).getByRole('button', { name: 'Disable Auto-merge' })
		).toBeEnabled();
	}}
>
	{@render bar({
		changes: pushed,
		upstream: upstream({ autoMerge: { enabled: true, canEnable: false, canDisable: true } })
	})}
</Story>

<Story
	name="Checks running with auto-merge enabled"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText('Checks running')).toBeVisible();
		await expect(canvas.getByRole('button', { name: 'Disable Auto-merge' })).toBeEnabled();
	}}
>
	{@render bar({
		changes: pushed,
		upstream: upstream({
			checks: { state: 'pending', total: 3, failed: 0, url: null },
			autoMerge: { enabled: true, canEnable: false, canDisable: true }
		})
	})}
</Story>

<Story
	name="Optional checks running"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText('Optional checks running')).toBeVisible();
		await expect(canvas.getByRole('button', { name: 'Merge PR' })).toBeEnabled();
	}}
>
	{@render bar({
		changes: pushed,
		upstream: upstream({
			checks: { state: 'pending', total: 3, failed: 0, url: null, optionalChecksRunning: true }
		})
	})}
</Story>

<Story
	name="Auto-merge while checks run"
	asChild
	play={async ({ canvasElement }) => {
		await expect(within(canvasElement).getByRole('button', { name: 'Auto-merge' })).toBeEnabled();
	}}
>
	{@render bar({
		changes: pushed,
		upstream: upstream({
			checks: { state: 'pending', total: 3, failed: 0, url: null },
			autoMerge: { enabled: false, canEnable: true, canDisable: false }
		})
	})}
</Story>

<Story
	name="Merge, not auto-merge, once ready"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('button', { name: /Merge PR/ })).toBeEnabled();
		await expect(canvas.queryByRole('button', { name: 'Auto-merge' })).toBeNull();
	}}
>
	{@render bar({
		changes: pushed,
		upstream: upstream({
			checks: { state: 'success', total: 3, failed: 0, url: null },
			autoMerge: { enabled: false, canEnable: true, canDisable: false }
		})
	})}
</Story>

<Story
	name="Narrow pull request pane"
	asChild
	play={async ({ canvas }) => {
		const active = canvas.getByRole('button', { name: /Address review/ });
		await expect(active).toHaveAttribute('aria-busy', 'true');
		await expect(active).toBeDisabled();
		await expect(canvas.getByRole('button', { name: 'Ready for review' })).toBeVisible();
		await expect(canvas.getByRole('button', { name: 'Fix errors' })).toBeVisible();
		await expect(canvas.getByRole('button', { name: 'Sync 1 incoming commit' })).toBeVisible();
		for (const actions of canvas.getAllByRole('group', { name: 'Actions' })) {
			await expect(actions.scrollWidth).toBeLessThanOrEqual(actions.clientWidth);
			for (const button of within(actions).getAllByRole('button')) {
				await expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
				await expect(button.scrollHeight).toBeLessThanOrEqual(button.clientHeight);
			}
		}
	}}
>
	<div class="flex w-56 flex-col gap-3 bg-bg">
		{@render bar(
			{
				changes: { ...pushed, incoming: { branch: 'origin/main', commits: 2 } },
				upstream: upstream({
					checks: { state: 'pending', total: 3, failed: 0, url: null },
					autoMerge: { enabled: false, canEnable: true, canDisable: false }
				})
			},
			{ fill: true }
		)}
		{@render bar(
			{
				changes: { ...pushed, incoming: { branch: 'origin/main', commits: 1 } },
				upstream: upstream({})
			},
			{ fill: true }
		)}
		{@render bar({ changes: pushed, upstream: upstream({ draft: true }) }, { fill: true })}
		{@render bar(
			{ changes: dirty, upstream: upstream({ checks: failing, review: 'changes_requested' }) },
			{ fill: true, pending: ['address-review'] }
		)}
		{@render bar({ changes: dirty, upstream: upstream({ conflicts: true }) }, { fill: true })}
	</div>
</Story>

<!-- Small, with only the next step. -->
<Story
	name="Compact"
	asChild
	play={async ({ canvasElement }) => {
		// blocked three ways, it offers only the most pressing of them
		const [blocked] = within(canvasElement).getAllByRole('group', { name: 'Next steps' });
		await expect(within(blocked).getAllByRole('button')).toHaveLength(1);
		// The compact ribbon fits inside its card, including when it shows a question.
		const card = canvasElement.querySelector('.w-72')!;
		for (const group of within(canvasElement).getAllByRole('group', { name: 'Next steps' }))
			await expect(group.getBoundingClientRect().right).toBeLessThanOrEqual(
				card.getBoundingClientRect().right
			);
	}}
>
	<div class="flex w-72 flex-col gap-3">
		{@render bar(
			{ changes: dirty, upstream: upstream({ checks: failing, review: 'changes_requested' }) },
			{ compact: true }
		)}
		{@render bar({ changes: pushed, upstream: upstream({}) }, { compact: true })}
		{@render bar(
			{ changes: pushed, upstream: upstream({ checks: failing }) },
			{ askingIn: '/workspaces/example', compact: true }
		)}
		{@render bar(
			{ changes: pushed, upstream: upstream({ conflicts: true }) },
			{ askingIn: '/workspaces/example', compact: true }
		)}
		{@render bar({ changes: pushed, upstream: upstream({ state: 'merged' }) }, { compact: true })}
	</div>
</Story>

<!-- The forge does not answer: what was last known stays, and a quiet sign says that it may be old. -->
<Story
	name="Forge unreachable"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('img', { name: /cannot be reached/ })).toBeVisible();
		await expect(canvas.getByText('Ready to merge')).toBeVisible();
	}}
>
	{@render bar(
		{ changes: pushed, upstream: upstream({}) },
		{ unreachable: 'GitHub did not answer' }
	)}
</Story>

<Story name="Archived workspace" asChild>
	{@render bar({ archived: true, changes: null, upstream: null })}
</Story>

<Story
	name="Outline actions"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const [wide, medium, narrow] = canvas.getAllByRole('group', { name: 'Next steps' });
		for (const group of [wide, medium, narrow]) {
			const sync = within(group).getByRole('button', { name: 'Sync 3 incoming commits' });
			const update = within(group).getByRole('button', { name: 'Update PR' });
			const pill = within(group).getByRole('group', { name: 'Actions' });
			await expect(within(pill).getAllByRole('button')).toEqual([sync, update]);
			const row = pill.closest('.item')!.getBoundingClientRect();
			const bounds = pill.getBoundingClientRect();
			await expect(pill).toHaveClass('rounded-full');
			await expect(getComputedStyle(sync).paddingLeft).toBe(getComputedStyle(update).paddingRight);
			const inset = bounds.top - row.top;
			await expect(inset).toBeGreaterThan(0);
			await expect(row.right - bounds.right).toBeCloseTo(inset);
			await expect(row.bottom - bounds.bottom).toBeCloseTo(inset);
			await expect(update.getBoundingClientRect().left).toBeCloseTo(
				sync.getBoundingClientRect().right
			);
			const divider = getComputedStyle(sync, '::after');
			await expect(divider.width).toBe('1px');
			await expect(parseFloat(divider.height)).toBeLessThan(sync.clientHeight);
			await expect(sync.firstElementChild).toHaveClass('icon-[lucide--arrow-down-to-line]');
			await expect(update.firstElementChild).toHaveClass('icon-[lucide--arrow-up-from-line]');
			await expect(within(sync).getByText('3')).toBeVisible();
			await expect(group.scrollWidth).toBeLessThanOrEqual(group.clientWidth);
		}
		await expect(within(wide).getByText('Sync')).toBeVisible();
		await expect(within(wide).getByText('Update PR')).toBeVisible();
		await expect(within(medium).getByText('Sync')).not.toBeVisible();
		await expect(within(medium).getByText('Update PR')).toBeVisible();
		await expect(within(narrow).getByText('Sync')).not.toBeVisible();
		await expect(within(narrow).getByText('Update PR')).not.toBeVisible();
	}}
>
	{@const state = {
		changes: { ...dirty, incoming: { branch: 'origin/main', commits: 3 } },
		upstream: upstream({})
	}}
	{#each ['w-128', 'w-92', 'w-72'] as width (width)}
		<Outline class={width + ' mb-2 sheet-quiet p-2'}>
			<OutlineNode rowKey="rooms" count={0} title="#42 Optional private room names">
				{#snippet actions()}
					<WorkspaceActions
						inline
						standing={standingOf(state)}
						actions={actionsFor(state)}
						{onaction}
					/>
				{/snippet}
			</OutlineNode>
		</Outline>
	{/each}
</Story>

<Story
	name="Outline action colours"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const [outline, work] = canvas.getAllByRole('region');
		const buttons = (region: HTMLElement) =>
			within(region)
				.getAllByRole('group', { name: 'Actions' })
				.flatMap((group) => within(group).getAllByRole('button'));
		const reference = buttons(work);
		await expect(buttons(outline)).toHaveLength(reference.length);
		for (const [i, button] of buttons(outline).entries()) {
			const original = getComputedStyle(reference[i]);
			await expect(button).toHaveStyle({
				color: original.color,
				backgroundColor: original.backgroundColor
			});
		}
	}}
>
	{@const blocked = { changes: pushed, upstream: upstream({ conflicts: true, checks: failing }) }}
	{@const ready = {
		changes: { ...pushed, incoming: { branch: 'origin/main', commits: 2 } },
		upstream: upstream({})
	}}
	{@const waiting = {
		changes: { ...pushed, incoming: { branch: 'origin/main', commits: 1 } },
		upstream: upstream({
			checks: { state: 'pending', total: 3, failed: 0, url: null },
			autoMerge: { enabled: false, canEnable: true, canDisable: false }
		})
	}}
	{@const rows = [
		{ title: '#4206 Room names', standing: standingOf(waiting), actions: actionsFor(waiting) },
		{
			title: '#4207 Update navigation',
			standing: standingOf(blocked),
			actions: actionsFor(blocked)
		},
		{ title: '#4208 Refresh the sidebar', standing: standingOf(ready), actions: actionsFor(ready) },
		{
			title: '#4209 Add custom emoji',
			standing: MERGED,
			actions: [{ ...CARRY_ON, aside: true }, ARCHIVE]
		},
		{
			title: '#4210 Simplify page titles',
			standing: CLOSED,
			actions: [{ ...CARRY_ON, aside: true }, ARCHIVE]
		}
	]}
	{#each [true, false] as inline (inline)}
		<section aria-label={inline ? 'Outline' : 'Work'} class="mb-2 w-144 sheet-quiet p-2">
			<Outline class="space-y-1">
				{#each rows as row (row.title)}
					{#snippet controls()}
						<WorkspaceActions
							{inline}
							fill
							standing={row.standing}
							actions={row.actions}
							{onaction}
						/>
					{/snippet}
					{#if inline}
						<OutlineNode rowKey={row.title} count={0} title={row.title} actions={controls} />
					{:else}
						{@render controls()}
					{/if}
				{/each}
			</Outline>
		</section>
	{/each}
</Story>
