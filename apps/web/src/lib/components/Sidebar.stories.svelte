<script module lang="ts">
	import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import type { WorkspaceStanding } from '@geordi/ui/actions';
	import type { Navigation } from '#lib/server/views.ts';
	import ContextMenu from '#lib/ui/ContextMenu.svelte';
	import type { Preview } from '#lib/sidebar-preview.ts';
	import { sidebarList } from '#lib/sidebar-attention.ts';
	import Sidebar from './Sidebar.svelte';

	const { Story } = defineMeta({
		title: 'Geordi/Sidebar',
		component: Sidebar,
		beforeEach() {
			filters.showSnoozed = false;
			focus.current = null;
			folded.current = [];
			repoOrder.current = [];
			order.current = [];
			arrived.current = false;
			loaded.current = false;
		}
	});

	type Item = Navigation['workspaces'][number];

	/** What is folded away: in the app, remembered in the browser. */
	const folded = $state({ current: [] as string[] });
	const repoOrder = $state({ current: [] as string[] });
	const order = $state({ current: [] as string[] });
	/** The repository shown alone: in the app, remembered in the browser too. */
	const focus = $state({ current: null as string | null });

	const filters = $state({ showSnoozed: false });
	/** Whether a workspace has come along since the story began. */
	const arrived = $state({ current: false });
	/** Whether navigation has arrived, in the story where it comes late. */
	const loaded = $state({ current: false });

	const ready: WorkspaceStanding = {
		label: 'Ready to merge',
		tone: 'ok',
		icon: 'icon-[lucide--circle-check]'
	};
	const conflictStanding: WorkspaceStanding = {
		label: 'Conflicts',
		problem: 'Conflict',
		tone: 'danger',
		icon: 'icon-[lucide--git-merge-conflict]'
	};
	const failing: WorkspaceStanding = {
		label: 'Checks failing',
		problem: 'Checks failed',
		checksFailed: true,
		tone: 'danger',
		icon: 'icon-[lucide--circle-x]'
	};
	const merged: WorkspaceStanding = {
		label: 'Merged',
		tone: 'merged',
		icon: 'icon-[lucide--git-merge]'
	};

	const workspace = (id: string, title: string, rest: Partial<Item> = {}): Item => ({
		id,
		title,
		repoId: 'geordi',
		parentId: null,
		status: 'idle',
		working: false,
		outcome: 'completed',
		standing: null,
		actions: [],
		branch: `geordi/${id}`,
		pull: null,
		updatedAt: '2026-11-18T12:00:00.000Z',
		...rest
	});

	const repo = (id: string, name: string, workspaceCount: number) => ({
		id,
		name,
		path: `/code/${id}`,
		registeredAt: '2026-11-14T09:00:00.000Z',
		workspaceCount,
		working: 0
	});

	/** One of each state a row can be in: what is at work, what waits, how the work stands. */
	const nav: Navigation = {
		referencePulls: [],
		repos: [
			repo('geordi', 'geordi', 8),
			repo('sample', 'sample-project', 2),
			repo('idle', 'no-workspaces', 0)
		],
		workspaces: [
			workspace('asking', 'Choose a storage engine', { outcome: 'asking' }),
			workspace('working', 'Scale live views and the event log', {
				status: 'running',
				working: true,
				outcome: null
			}),
			workspace('aide', 'Review the daemon', {
				parentId: 'working',
				delegated: true,
				status: 'running',
				working: true,
				outcome: null
			}),
			workspace('ready', 'Raise light mode text contrast', {
				standing: ready,
				actions: [{ id: 'merge-pull', label: 'Merge PR', icon: 'icon-[lucide--merge]' }]
			}),
			workspace('tokens', 'Check every token in dark mode', {
				parentId: 'ready',
				actions: [{ id: 'archive', label: 'Archive', icon: 'icon-[lucide--archive]' }]
			}),
			workspace('failing', 'Guard shared worktrees from update and continue', {
				standing: failing,
				actions: [{ id: 'fix-checks', label: 'Fix errors', icon: 'icon-[lucide--wrench]' }]
			}),
			workspace('conflict', 'Update the daemon protocol', {
				standing: { label: 'Conflicts', tone: 'danger', icon: 'icon-[lucide--git-merge-conflict]' },
				actions: [
					{
						id: 'resolve-conflicts',
						label: 'Resolve conflicts',
						icon: 'icon-[lucide--git-merge-conflict]'
					}
				]
			}),
			workspace('merged', 'Run checks, lint and tests in CI', {
				standing: merged,
				actions: [
					{
						id: 'continue',
						label: 'Continue',
						icon: 'icon-[lucide--git-branch-plus]',
						aside: true
					},
					{ id: 'archive', label: 'Archive', icon: 'icon-[lucide--archive]' }
				]
			}),
			workspace('plain', 'Try out the new parser', {
				repoId: 'sample',
				waiting: true,
				working: true,
				status: 'running',
				outcome: null
			}),
			workspace(
				'long',
				'A title that is far too long to fit into the sidebar at any sensible width',
				{
					repoId: 'sample',
					standing: ready
				}
			)
		],
		access: [],
		preferences: { identifyClaude: false, keepAwake: false },
		activeAgents: [],
		harnesses: null
	};

	/** A tree with a workspace of another repository in it (FDR-016): listed with its root. */
	const acrossRepos: Navigation = {
		...nav,
		workspaces: [
			...nav.workspaces,
			workspace('abroad', 'Teach the sample parser the new syntax', {
				repoId: 'sample',
				parentId: 'failing',
				delegated: true
			})
		]
	};

	const pullOf = (
		number: string,
		title: string,
		branch: string,
		base: string,
		rest: Partial<NonNullable<Item['pull']>> = {}
	): Item['pull'] => ({ number, url: null, title, state: 'open', branch, base, ...rest });

	/**
	 * A goal (FDR-024): a planner whose agents split a feature into a stack, each pull request
	 * in a workspace of its own, and a draft not yet a pull request.
	 */
	const goals: Navigation = {
		...nav,
		repos: [repo('chatto', 'chatto', 15)],
		workspaces: [
			workspace('plan', 'Forum rooms', {
				repoId: 'chatto',
				standing: merged,
				pull: pullOf('4014', 'Group room views by room format', 'room-views', 'main', {
					state: 'merged'
				})
			}),
			workspace('titles', 'Thread titles', {
				repoId: 'chatto',
				parentId: 'plan',
				delegated: true,
				standing: merged,
				pull: pullOf('4012', 'Thread titles in the protocol', 'thread-titles', 'main', {
					state: 'merged'
				})
			}),
			workspace('backend', 'Forum rooms backend', {
				repoId: 'chatto',
				parentId: 'plan',
				delegated: true,
				status: 'running',
				working: true,
				outcome: null,
				standing: failing,
				pull: pullOf('4016', 'Forum room format and thread titles', 'forum-backend', 'room-views')
			}),
			workspace('settings', 'Forum settings', {
				repoId: 'chatto',
				parentId: 'plan',
				delegated: true,
				standing: ready,
				pull: pullOf('4018', 'Forum settings page', 'forum-settings', 'room-views')
			}),
			workspace('search', 'Room search', {
				repoId: 'chatto',
				parentId: 'plan',
				delegated: true,
				pull: pullOf('4019', 'Room search', 'room-search', 'room-views')
			}),
			workspace('api', 'Reply API', {
				repoId: 'chatto',
				parentId: 'backend',
				delegated: true,
				pull: pullOf('4017', 'Reply API', 'reply-api', 'forum-backend')
			}),
			workspace('frontend', 'Forum rooms frontend', {
				repoId: 'chatto',
				parentId: 'backend',
				delegated: true,
				outcome: 'asking'
			}),
			workspace('audit', 'Event Log → Audit Log', {
				repoId: 'chatto',
				standing: ready,
				pull: pullOf('3990', 'Rename the event log', 'audit-log', 'main'),
				actions: [{ id: 'merge-pull', label: 'Merge PR', icon: 'icon-[lucide--merge]' }]
			}),
			workspace('audit-view', 'Audit log view', {
				repoId: 'chatto',
				parentId: 'audit',
				delegated: true,
				pull: pullOf('3991', 'Show the audit log', 'audit-view', 'audit-log')
			}),
			// a planner with no pull request of its own: it sums up those under it
			workspace('moderation', 'Moderation tools', { repoId: 'chatto' }),
			workspace('reports', 'Reports queue', {
				repoId: 'chatto',
				parentId: 'moderation',
				delegated: true,
				standing: merged,
				pull: pullOf('3980', 'Reports queue', 'reports', 'main', { state: 'merged' })
			}),
			workspace('bans', 'Bans', {
				repoId: 'chatto',
				parentId: 'moderation',
				delegated: true,
				pull: pullOf('3981', 'Bans', 'bans', 'main')
			}),
			workspace('appeals', 'Ban appeals', {
				repoId: 'chatto',
				parentId: 'moderation',
				delegated: true,
				pull: pullOf('3982', 'Ban appeals', 'appeals', 'bans')
			}),
			workspace('review', 'Review appeals', {
				repoId: 'chatto',
				parentId: 'moderation',
				delegated: true,
				pull: pullOf('3983', 'Review appeals', 'review', 'appeals')
			}),
			workspace('guidelines', 'Community guidelines', {
				repoId: 'chatto',
				parentId: 'moderation',
				delegated: true,
				pull: pullOf('3984', 'Community guidelines', 'guidelines', 'main')
			})
		]
	};

	/** More than fits: a few more workspaces at the top. */
	const crowded: Navigation = {
		...nav,
		workspaces: [
			workspace('everywhere', 'Ship the protocol bump everywhere', {
				status: 'running',
				working: true,
				outcome: null
			}),
			workspace('triage', 'Triage this week’s issues'),
			workspace('bump', 'Bump the protocol in the daemon', {
				parentId: 'everywhere',
				status: 'running',
				working: true,
				outcome: null
			}),
			...nav.workspaces
		]
	};
</script>

{#snippet frame(
	nav: Navigation | undefined,
	path: string,
	lost = false,
	previews?: Map<string, Preview>
)}
	<!-- as the layout holds it: in the frame, as tall as the window -->
	<div class="flex h-dvh max-h-full w-64 bg-frame p-2">
		<Sidebar
			{nav}
			{previews}
			list={sidebarList(nav, {
				showSnoozed: filters.showSnoozed,
				focus: focus.current,
				repoOrder: repoOrder.current,
				order: order.current,
				viewed: path.split('/')[2]
			})}
			{path}
			{folded}
			bind:repoOrder={repoOrder.current}
			bind:order={order.current}
			{focus}
			bind:showSnoozed={filters.showSnoozed}
			{lost}
		/>
	</div>
{/snippet}

<Story
	name="Team work"
	asChild
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('link', { name: '#4065' })).toHaveAttribute(
			'href',
			'/workspaces/cleanup?work=4065&repo=sample'
		);
		await expect(canvas.getByRole('img', { name: 'Checks running' })).toBeVisible();
		await expect(canvas.getByRole('link', { name: '2 PRs' })).toHaveAttribute(
			'href',
			'/workspaces/rooms?work=all'
		);
		const rooms = within(canvas.getByText('Rooms 2.0').closest('li')!);
		await expect(rooms.getByRole('img', { name: 'Working' })).toBeVisible();
		await expect(rooms.queryByText('Checks failed')).toBeNull();
		await expect(
			canvas.getByRole('button', { name: 'Archive — Finished work' })
		).toBeInTheDocument();
		const active = canvas.getByRole('link', { name: 'Frontend cleanup survey' });
		await expect(
			within(active.closest('li')!).queryByRole('button', { name: /Archive/ })
		).toBeNull();
		await fireEvent.contextMenu(active);
		await canvas.findByRole('menuitem', { name: 'Rename workspace' });
		await expect(canvas.queryByRole('menuitem', { name: 'Archive' })).toBeNull();
		await userEvent.keyboard('{Tab}');
		await waitFor(() => expect(canvas.queryByRole('menu')).toBeNull());
	}}
>
	{@render frame(
		{
			...nav,
			repos: [repo('geordi', 'chatto', 3)],
			workspaces: [
				workspace('cleanup', 'Frontend cleanup survey', {
					teamOpenPulls: 1,
					pull: pullOf('4065', 'Split up the timeline', 'timeline', 'main', { repoId: 'sample' }),
					standing: {
						label: 'Checks running',
						tone: 'neutral',
						icon: 'icon-[lucide--circle-dashed] motion-safe:animate-checks-spin'
					}
				}),
				workspace('rooms', 'Rooms 2.0', {
					teamOpenPulls: 2,
					working: true,
					status: 'running',
					standing: { ...failing, label: '#4067 · Checks failing' }
				}),
				workspace('done', 'Finished work', {
					teamOpenPulls: 0,
					standing: merged,
					actions: [{ id: 'archive', label: 'Archive', icon: 'icon-[lucide--archive]' }]
				})
			]
		},
		'/workspaces/cleanup'
	)}
	<ContextMenu />
</Story>

<Story
	name="Workspaces"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('link', { name: /^Raise light mode/ })).toHaveAttribute(
			'aria-current',
			'page'
		);
		const geordi = canvas.getByRole('group', { name: 'geordi' });
		const sample = canvas.getByRole('group', { name: 'sample-project' });
		await expect(geordi.compareDocumentPosition(sample)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
		const headingLeft = within(geordi).getByText('geordi').getBoundingClientRect().left;
		const rootLeft = canvas
			.getByText('Raise light mode text contrast')
			.getBoundingClientRect().left;
		const childLeft = canvas
			.getByText('Check every token in dark mode')
			.getBoundingClientRect().left;
		await expect(rootLeft).toBeGreaterThan(headingLeft);
		await expect(childLeft).toBeGreaterThan(rootLeft);
		await expect(canvas.queryByRole('button', { name: /New folder|Zoom/ })).toBeNull();
		// Empty repositories are available in the picker but have no workspace group.
		await expect(canvas.queryByRole('group', { name: 'no-workspaces' })).toBeNull();
		await expect(canvas.queryByText('Reconnecting')).toBeNull();

		for (const [title, child] of [
			['Raise light mode text contrast', 'Check every token in dark mode'],
			['geordi', 'Raise light mode text contrast']
		]) {
			await fireEvent.click(canvas.getByRole('button', { name: `Collapse ${title}` }));
			await waitFor(() => expect(canvas.queryByText(child)).toBeNull());
			await fireEvent.click(canvas.getByRole('button', { name: `Expand ${title}` }));
			await waitFor(() => expect(canvas.getByText(child)).toBeVisible());
		}
	}}
>
	{@render frame(nav, '/workspaces/ready')}
</Story>

<Story
	name="Goals with pull requests"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		// every workspace sits directly under its goal: the goal's own pull request on its row,
		// then a stack bottom first
		const titles = [
			'Forum rooms',
			// merged on its own: first, as it landed
			'Thread titles',
			'Forum rooms backend',
			'Reply API',
			// siblings follow the complete first branch
			'Forum settings',
			'Room search',
			'Forum rooms frontend'
		].map((title) => canvas.getByText(title));
		for (const [above, below] of titles.slice(1).map((title, index) => [titles[index], title]))
			await expect(above.compareDocumentPosition(below)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
		const left = (title: HTMLElement) => title.closest('li')!.getBoundingClientRect().left;
		for (const title of titles.slice(2)) await expect(left(title)).toBe(left(titles[1]));
		await expect(left(titles[1])).toBeGreaterThan(left(titles[0]));
		// its pull request's number is a pill on its row
		await expect(titles[1].closest('li')).toContainElement(canvas.getByText('#4012'));
		// which opens its workspace at the pull request
		await expect(canvas.getByRole('link', { name: '#4012' })).toHaveAttribute(
			'href',
			expect.stringMatching(/\/workspaces\/titles\?work=4012$/)
		);
		await expect(canvas.getByText('#4014')).toBeVisible();
		// a goal with a pull request of its own stands as that does, like any row
		const audit = canvas.getByText('Event Log → Audit Log').closest('li')!;
		await expect(within(audit).getByTitle('Ready to merge')).toBeInTheDocument();
		await expect(canvas.queryByText('0 of 2 merged')).toBeNull();
		await expect(canvas.getByText('#3990')).toBeVisible();
		await expect(canvas.queryByText('Rename the event log')).toBeNull();
		// one without sums up the pull requests under it
		await expect(canvas.getByText('1 of 5 merged')).toBeInTheDocument();
		const rails = (title: string) =>
			Array.from(
				canvas.getByText(title).closest('li')!.querySelectorAll('[data-stack-rail]'),
				(line) => line.getAttribute('data-stack-rail')
			);
		await expect(titles.map((title) => rails(title.textContent!))).toEqual([
			['start', 'start'],
			['through', 'through'],
			['middle', 'through'],
			['end', 'through'],
			['fork'],
			['end'],
			[]
		]);
		await expect(
			['Bans', 'Ban appeals', 'Review appeals', 'Community guidelines'].map(rails)
		).toEqual([['start'], ['middle'], ['end'], []]);
		await expect(rails('Event Log → Audit Log')).toEqual(['start']);
		await expect(rails('Audit log view')).toEqual(['end']);
		const fork = canvasElement.querySelector('[data-stack-rail="fork"]')!;
		await expect(getComputedStyle(fork.firstElementChild!).borderBottomColor).toBe(
			getComputedStyle(fork).borderInlineStartColor
		);
		// The shared lane passes Forum settings without lighting its elbow.
		const trace = () =>
			Array.from(canvasElement.querySelectorAll('[data-stack-trace]'), (line) =>
				line.getAttribute('data-stack-trace')
			);
		const search = canvas.getByText('Room search').closest('li')!;
		await fireEvent.mouseEnter(search);
		await waitFor(() =>
			expect(trace()).toEqual(['start', 'through', 'through', 'through', 'through', 'end'])
		);
		await fireEvent.mouseLeave(search);
		await waitFor(() => expect(trace()).toEqual([]));
		await fireEvent.click(canvas.getByRole('button', { name: 'Collapse Event Log → Audit Log' }));
		await waitFor(() => expect(rails('Event Log → Audit Log')).toEqual([]));
		await fireEvent.click(canvas.getByRole('button', { name: 'Expand Event Log → Audit Log' }));
		await waitFor(() => expect(rails('Event Log → Audit Log')).toEqual(['start']));
	}}
>
	{@render frame(goals, '/workspaces/backend')}
</Story>

<Story
	name="Goal based on a child pull request"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const goal = canvas.getByText('Publish API').closest('a')!;
		const consumer = canvas.getByText('Client SDK').closest('a')!;
		const trace = () => canvasElement.querySelectorAll('[data-stack-trace]');
		await expect(goal).toHaveAccessibleDescription('Builds on pull request #10');
		await expect(consumer).toHaveAccessibleDescription('Builds on pull request #11');
		await fireEvent.mouseEnter(consumer.closest('li')!);
		await waitFor(() => expect(trace()).toHaveLength(5));
		await fireEvent.click(canvas.getByRole('button', { name: 'Collapse Publish API' }));
		await waitFor(() => expect(canvas.queryByText('Client SDK')).toBeNull());
		await expect(canvasElement.querySelector('[data-stack-rail]')).toBeNull();
		await fireEvent.click(canvas.getByRole('button', { name: 'Expand Publish API' }));
		await waitFor(() => expect(canvas.getByText('Client SDK')).toBeVisible());
		await expect(trace()).toHaveLength(0);
		await userEvent.keyboard('{Tab}');
		goal.focus();
		await waitFor(() => expect(trace()).toHaveLength(2));
		await userEvent.keyboard('{ArrowDown}');
		await waitFor(() => expect(trace()).toHaveLength(0));
		await userEvent.keyboard('{ArrowDown}');
		await waitFor(() => expect(trace()).toHaveLength(5));
		await userEvent.keyboard('{ArrowLeft}');
		await expect(goal).toHaveFocus();
		await userEvent.keyboard('{ArrowLeft}');
		await waitFor(() => expect(canvas.queryByText('Client SDK')).toBeNull());
		await userEvent.keyboard('{ArrowRight}');
		await waitFor(() => expect(canvas.getByText('Client SDK')).toBeVisible());
		goal.blur();
		await waitFor(() => expect(trace()).toHaveLength(0));
	}}
>
	{@render frame(
		{
			...nav,
			repos: [repo('geordi', 'geordi', 3)],
			workspaces: [
				workspace('api', 'Publish API', { pull: pullOf('11', 'Publish API', 'api', 'schema') }),
				workspace('schema', 'Data model', {
					parentId: 'api',
					pull: pullOf('10', 'Data model', 'schema', 'main')
				}),
				workspace('client', 'Client SDK', {
					parentId: 'api',
					pull: pullOf('12', 'Client SDK', 'client', 'api')
				})
			]
		},
		'/workspaces/api'
	)}
</Story>

<Story
	name="Reorder repositories"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const source = canvas.getByRole('group', { name: 'geordi' });
		const target = canvas.getByRole('group', { name: 'sample-project' });
		const header = source.querySelector('[draggable="true"]')!;
		const child = canvas.getByText('Try out the new parser');
		const dataTransfer = new DataTransfer();
		await fireEvent.dragStart(header, { dataTransfer });
		const clientY = child.getBoundingClientRect().top + 2;
		await fireEvent.dragOver(child, { dataTransfer, clientY });
		await expect(target.querySelector('span.bg-accent')).toBeVisible();
		await fireEvent.drop(child, { dataTransfer, clientY });
		await expect(target.nextElementSibling).toBe(source);
		await expect(order.current).toEqual([]);
		await fireEvent.click(canvas.getByRole('button', { name: 'Collapse geordi' }));
		await fireEvent.dragStart(header, { dataTransfer });
		const before = { dataTransfer, clientY: target.getBoundingClientRect().top + 2 };
		await fireEvent.dragOver(target, before);
		await fireEvent.drop(target, before);
		await expect(source.nextElementSibling).toBe(target);
		await expect(canvas.getByRole('button', { name: 'Expand geordi' })).toBeVisible();
	}}
>
	{@render frame(nav, '/workspaces/ready')}
</Story>

<Story
	name="Reorder workspaces"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const row = (title: string) => canvas.getByText(title).closest('li')!;
		const source = row('Choose a storage engine');
		const target = row('Raise light mode text contrast');
		const child = row('Check every token in dark mode');
		const otherRepo = row('Try out the new parser');
		const dataTransfer = new DataTransfer();
		await expect(source).toHaveAttribute('draggable', 'true');
		// work under a goal moves with it (FDR-024)
		await expect(child).not.toHaveAttribute('draggable', 'true');
		await fireEvent.dragStart(source, { dataTransfer });
		await fireEvent.drop(otherRepo, { dataTransfer });
		await expect(order.current).toEqual([]);

		await fireEvent.dragStart(source, { dataTransfer });
		const clientY = target.getBoundingClientRect().bottom - 2;
		await fireEvent.dragOver(target, { dataTransfer, clientY });
		await expect(child.querySelector('span.bg-accent')).toBeVisible();
		await fireEvent.drop(child, {
			dataTransfer,
			clientY: child.getBoundingClientRect().bottom - 2
		});
		await expect(child.nextElementSibling).toBe(source);
		await expect(child.querySelector('span.bg-accent')).toBeNull();

		await fireEvent.contextMenu(source);
		const move = await canvas.findByRole('menuitem', { name: 'Move workspace' });
		move.focus();
		await fireEvent.keyDown(move, { key: 'ArrowRight' });
		await fireEvent.click(await canvas.findByRole('menuitem', { name: 'Move up' }));
		await expect(source.nextElementSibling).toBe(target);
		await expect(target.nextElementSibling).toBe(child);
	}}
>
	{@render frame(nav, '/workspaces/ready')}
	<ContextMenu />
</Story>

<Story
	name="A workspace comes and goes"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const sliding = (element: Element) => expect(element.getAnimations().length).toBeGreaterThan(0);
		// what is there when navigation arrives does not slide in
		loaded.current = true;
		const group = (await canvas.findByText('Try out the new parser')).closest('ul')!.parentElement!;
		await expect(group.getAnimations()).toHaveLength(0);
		arrived.current = true;
		const row = (await canvas.findByText('Just started')).closest('li')!;
		await sliding(row);
		arrived.current = false;
		await sliding(row);
		await waitFor(() => expect(canvas.queryByText('Just started')).toBeNull());
	}}
>
	{@render frame(
		loaded.current
			? {
					...nav,
					workspaces: arrived.current
						? [workspace('new', 'Just started', { repoId: 'sample' }), ...nav.workspaces]
						: nav.workspaces
				}
			: undefined,
		'/workspaces/ready'
	)}
</Story>

<Story
	name="Workspace action pills"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const idle = canvas.getByRole('link', { name: /Check every token/ });
		idle.focus();
		const cleanRow = within(idle.closest('li')!);
		// nothing to do on it
		await expect(cleanRow.queryAllByRole('button')).toEqual([]);
		await expect(cleanRow.queryByRole('img')).toBeNull();
		for (const label of ['Merge PR', 'Fix errors', 'Resolve conflicts', 'Archive']) {
			const pill = canvas.getByText(label, { selector: 'button' });
			const row = within(pill.closest('li')!);
			await expect(pill).toHaveStyle({ cursor: 'pointer' });
			await expect(getComputedStyle(pill).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
			const diameter = pill.getBoundingClientRect().height;
			await expect(pill.getBoundingClientRect().width).toBe(diameter);
			row.getByRole('link').focus();
			await waitFor(() => expect(pill.clientWidth).toBeGreaterThanOrEqual(pill.scrollWidth));
			pill.focus();
			await expect(pill).toHaveFocus();
			const { left, right, top, height } = pill.getBoundingClientRect();
			for (const x of [left + 3, (left + right) / 2, right - 3]) {
				const target = document.elementFromPoint(x, top + height / 2);
				await expect(target?.closest('button')).toBe(pill);
			}
		}
	}}
>
	{@render frame(nav, '/workspaces/ready')}
</Story>

<Story
	name="Delegated workspaces"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const rowActions = (name: string) =>
			canvas.getByText(name).closest('li')!.querySelector<HTMLElement>('[data-row-actions]')!;
		await expect(canvas.getByRole('img', { name: 'Ready to merge' })).toBeVisible();
		// drafts under the goal read as plainly as the goal, each saying how it stands
		for (const name of [
			'Release plan',
			'Write notes',
			'Check build',
			'Review logs',
			'Test upgrade'
		])
			await expect(canvas.getByText(name)).toHaveStyle({ fontSize: '16px' });
		await expect(
			within(rowActions('Check build')).getByRole('link', { name: 'Checks failing — Check build' })
		).toBeVisible();
		await expect(within(rowActions('Write notes')).getByText('Merge PR')).toBeInTheDocument();
		await expect(
			within(rowActions('Test upgrade')).getByRole('img', { name: 'Working' })
		).toBeVisible();
	}}
>
	{@const merge = {
		id: 'merge-pull',
		label: 'Merge PR',
		icon: 'icon-[lucide--merge]'
	} as const}
	{@const delegated = { parentId: 'release', delegated: true }}
	{@render frame(
		{
			...nav,
			repos: [repo('geordi', 'geordi', 5)],
			workspaces: [
				workspace('release', 'Release plan', { standing: ready }),
				workspace('notes', 'Write notes', {
					...delegated,
					standing: ready,
					actions: [merge]
				}),
				workspace('installer', 'Check build', { ...delegated, standing: failing }),
				workspace('changelog', 'Review logs', { ...delegated, outcome: 'asking' }),
				workspace('upgrade', 'Test upgrade', {
					...delegated,
					standing: ready,
					working: true,
					status: 'running',
					outcome: null
				})
			]
		},
		'/workspaces/release'
	)}
</Story>

<!-- A command left running is no agent's work: no spinner. Archiving would end it, also from
     the workspace above, so neither row offers that. -->
<Story
	name="Background command"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await waitFor(() => expect(canvas.getByText('Watch the release build')).toBeVisible());
		await expect(canvas.queryByRole('img', { name: 'Working' })).toBeNull();
		await expect(canvas.queryByRole('button', { name: /^Archive — / })).toBeNull();
	}}
>
	{@const archive = { id: 'archive', label: 'Archive', icon: 'icon-[lucide--archive]' } as const}
	{@render frame(
		{
			...nav,
			repos: [repo('geordi', 'geordi', 2)],
			workspaces: [
				workspace('release', 'Release plan', { standing: merged, actions: [archive] }),
				workspace('build', 'Watch the release build', {
					parentId: 'release',
					delegated: true,
					standing: merged,
					unfinished: true,
					outcome: null
				})
			]
		},
		'/workspaces/release'
	)}
</Story>

<Story
	name="Snoozed"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const showSnoozed = canvas.getByRole('button', { name: 'Show snoozed workspaces' });
		await expect(showSnoozed).toHaveAttribute('aria-pressed', 'false');
		await waitFor(() => expect(canvas.getByText('Choose a storage engine')).toBeVisible());
		await waitFor(() =>
			expect(canvas.queryByText('Scale live views and the event log')).toBeNull()
		);
		// put aside with the workspace whose agent started it
		await expect(canvas.queryByText('Review the daemon')).toBeNull();
		await fireEvent.click(canvas.getByRole('button', { name: 'Repository: All repositories' }));
		await fireEvent.click(await canvas.findByRole('option', { name: 'sample-project' }));
		await expect(canvas.getByText('No workspaces match these filters.')).toBeVisible();
		await fireEvent.click(showSnoozed);
		await expect(showSnoozed).toHaveAttribute('aria-pressed', 'true');
		await waitFor(() => expect(canvas.getByText('Try out the new parser')).toBeVisible());
		await fireEvent.click(canvas.getByRole('button', { name: 'Repository: sample-project' }));
		await fireEvent.click(await canvas.findByRole('option', { name: 'All repositories' }));
		await waitFor(() => expect(canvas.getByText('Review the daemon')).toBeVisible());
	}}
>
	{@render frame(
		{
			...nav,
			workspaces: nav.workspaces.map((w) =>
				w.id === 'working' || w.id === 'aide' || w.repoId === 'sample'
					? { ...w, snoozedUntil: 'indefinitely' }
					: w
			)
		},
		'/'
	)}
</Story>

<Story
	name="Snoozed, on screen"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		// the workspace on screen stays in the list, though it is snoozed; what it started does not
		await waitFor(() =>
			expect(canvas.getByText('Scale live views and the event log')).toBeVisible()
		);
		await expect(canvas.queryByText('Review the daemon')).toBeNull();
		await expect(canvas.queryByText(/^Snoozed until/)).toBeNull();
		await fireEvent.contextMenu(
			canvas.getByRole('link', { name: 'Scale live views and the event log' })
		);
		await expect(await canvas.findByText(/^Snoozed until/)).toBeVisible();
		await expect(canvas.getByRole('menuitem', { name: 'Unsnooze' })).toBeVisible();
	}}
>
	{@render frame(
		{
			...nav,
			workspaces: nav.workspaces.map((w) =>
				w.id === 'working' || w.id === 'aide'
					? { ...w, snoozedUntil: new Date(2026, 11, 7, 9).getTime() }
					: w
			)
		},
		'/workspaces/working'
	)}
	<ContextMenu />
</Story>

<Story
	name="Scrollable workspace list"
	asChild
	play={async ({ canvasElement }) => {
		const list = canvasElement.querySelector<HTMLElement>('.scroll-fade')!;
		await waitFor(() => expect(list).toHaveClass('more-below'));
		await expect(list).not.toHaveClass('more-above');
		list.scrollTop = (list.scrollHeight - list.clientHeight) / 2;
		await waitFor(() => expect(list).toHaveClass('more-above', 'more-below'));
		list.scrollTop = list.scrollHeight;
		await waitFor(() => expect(list).not.toHaveClass('more-below'));
		await expect(list).toHaveClass('more-above');
		list.scrollTop = 0;
	}}
>
	<div class="h-96">
		{@render frame(crowded, '/workspaces/ready')}
	</div>
</Story>

<Story name="On the archive" asChild>
	{@render frame(nav, '/archive')}
</Story>

<Story
	name="Nothing yet"
	asChild
	play={async ({ canvasElement }) => {
		const menu = within(canvasElement).getByRole('navigation', { name: 'Workspace navigation' });
		const [create, archive, settings] = within(menu).getAllByRole('link');
		await expect(create).toHaveAccessibleName('New workspace');
		await expect(create).toHaveAttribute('aria-current', 'page');
		await expect(archive).toHaveAccessibleName('Archive');
		await expect(settings).toHaveAccessibleName(/Settings/);
	}}
>
	{@render frame(undefined, '/')}
</Story>

<Story name="Reconnecting with workspaces" asChild>
	{@render frame(nav, '/workspaces/ready', true)}
</Story>

<Story
	name="Last known standings"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const readyRow = within(canvas.getByText('Raise light mode text contrast').closest('li')!);
		await expect(readyRow.getByRole('img', { name: 'Last known: Ready to merge' })).toBeVisible();
		await expect(canvas.getByRole('button', { name: /^Needs attention/ })).toHaveTextContent('1');
		await expect(canvas.getByText('#829').closest('a')).toBeNull();
		await expect(canvas.queryByRole('button', { name: /Merge PR/ })).toBeNull();
	}}
>
	{@render frame(
		{
			...nav,
			workspaces: nav.workspaces.map((row) => ({
				...row,
				actions: [],
				standing: null,
				awaitingStanding: true as const
			}))
		},
		'/workspaces/ready',
		false,
		new Map(
			nav.workspaces.flatMap((row) =>
				row.standing
					? [
							[
								row.id,
								{
									id: row.id,
									updatedAt: row.updatedAt,
									at: 1,
									sign: row.standing,
									badge: row.id === 'ready' ? '#829' : undefined
								}
							] as const
						]
					: []
			)
		)
	)}
</Story>

<Story name="Waiting for navigation" asChild>
	{@render frame(undefined, '/', true)}
</Story>

<Story
	name="A tree across repositories"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		// under its parent, with its own repository's picture
		const title = canvas.getByText('Teach the sample parser the new syntax');
		const row = title.closest('li')!;
		await expect(row.previousElementSibling).toHaveTextContent(
			'Guard shared worktrees from update and continue'
		);
		// the picture of the repository its worktree is in, not its parent's
		await expect(row.querySelector('img[src^="/repos/sample/icon"]')).not.toBeNull();
		await expect(await within(row).findByText('S')).toBeVisible();
		await expect(within(row).queryByRole('img', { name: 'Delegated workspace' })).toBeNull();
	}}
>
	{@render frame(acrossRepos, '/workspaces/abroad')}
</Story>

<Story
	name="Focus a repository"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await fireEvent.click(canvas.getByRole('button', { name: 'Repository: All repositories' }));
		await fireEvent.click(await canvas.findByRole('option', { name: 'sample-project' }));
		// the others slide away
		await waitFor(() => expect(canvas.queryByText('Raise light mode text contrast')).toBeNull());
		await waitFor(() => expect(canvas.getByText('Try out the new parser')).toBeVisible());
		await fireEvent.click(canvas.getByRole('button', { name: 'Repository: sample-project' }));
		await fireEvent.click(await canvas.findByRole('option', { name: 'All repositories' }));
		await waitFor(() => expect(canvas.getByText('Raise light mode text contrast')).toBeVisible());
	}}
>
	{@render frame(nav, '/workspaces/plain')}
</Story>

<Story
	name="Focus an empty repository"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await fireEvent.click(canvas.getByRole('button', { name: 'Repository: All repositories' }));
		await fireEvent.click(await canvas.findByRole('option', { name: 'no-workspaces' }));
		await expect(canvas.getByRole('button', { name: 'Repository: no-workspaces' })).toBeVisible();
		await expect(canvas.getByText('No workspaces match these filters.')).toBeVisible();
	}}
>
	{@render frame(nav, '/')}
</Story>

<Story
	name="Rename workspace"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await fireEvent.contextMenu(canvas.getByText('Raise light mode text contrast'));
		await fireEvent.click(await canvas.findByRole('menuitem', { name: 'Rename workspace' }));
		const field = await canvas.findByRole('textbox', { name: 'Workspace name' });
		await expect(field).toHaveValue('Raise light mode text contrast');
		await expect(field).toHaveFocus();
		await fireEvent.input(field, { target: { value: '  ' } });
		await expect(canvas.getByRole('button', { name: 'Rename' })).toBeDisabled();
		await fireEvent.click(canvas.getByRole('button', { name: 'Cancel' }));
		await expect(canvas.queryByRole('dialog')).toBeNull();
	}}
>
	{@render frame(nav, '/workspaces/ready')}
	<ContextMenu />
</Story>

<Story
	name="Snooze menu"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await fireEvent.contextMenu(canvas.getByRole('link', { name: 'Choose a storage engine' }));
		const snooze = await canvas.findByRole('menuitem', { name: 'Snooze' });
		snooze.focus();
		await fireEvent.keyDown(snooze, { key: 'ArrowRight' });
		const options = await canvas.findByRole('menu', { name: 'Snooze' });
		await expect(snooze).toHaveAttribute('aria-expanded', 'true');
		await expect(canvas.getByRole('menuitem', { name: 'Rename workspace' })).toBeVisible();
		const first = within(options).getByRole('menuitem', { name: 'In 1 hour' });
		await expect(first).toHaveFocus();
		for (const name of ['Tonight', 'Tomorrow morning', 'Next week', 'Indefinitely'])
			await expect(within(options).getByRole('menuitem', { name })).toBeVisible();
		await fireEvent.keyDown(first, { key: 'ArrowLeft' });
		await waitFor(() => expect(options).not.toBeVisible());
		await expect(snooze).toHaveFocus();

		await fireEvent.pointerEnter(snooze, { pointerType: 'mouse' });
		await expect(options).not.toBeVisible();
		await expect(await canvas.findByRole('menu', { name: 'Snooze' })).toBeVisible();
		await expect(snooze).toHaveFocus();

		// Native light dismiss uses this target for real pointer clicks.
		await expect(snooze).toHaveAttribute('popovertarget', options.id);
		await fireEvent.click(snooze);
		await expect(options).toBeVisible();
		await expect(snooze).toHaveAttribute('aria-expanded', 'true');
		await expect(within(options).getByRole('menuitem', { name: 'In 1 hour' })).toHaveFocus();
	}}
>
	{@render frame(nav, '/')}
	<ContextMenu />
</Story>

<Story
	name="Needs attention"
	asChild
	globals={{ theme: 'dark' }}
	play={async ({ canvas }) => {
		const answer = canvas.getByRole('link', { name: 'Open agent question' });
		await expect(answer).toHaveAttribute('href', '/workspaces/storage?question');
		await expect(within(answer.closest('li')!).getByRole('img', { name: 'Working' })).toBeVisible();
		await expect(
			canvas.getByRole('link', { name: 'Checks failing — Live updates' })
		).toHaveAttribute('href', '/workspaces/live?work=816&repo=sample');
		await expect(
			canvas.getByRole('link', { name: 'Review changes — Review toolbar' })
		).toHaveAttribute('href', '/workspaces/review?changes=child&resume');
		await expect(
			canvas.getByRole('link', { name: 'Ready to merge — Room search' })
		).toHaveAttribute('href', '/workspaces/search?work=817&section=pull');
		await expect(
			canvas.getByRole('link', { name: 'Turn failed — Import history' })
		).toHaveAttribute('href', '/workspaces/history?agent=worker');
		await expect(canvas.getByText('Conflict')).toBeVisible();
		await expect(canvas.getByRole('link', { name: '2 PRs' })).toHaveAttribute(
			'href',
			'/workspaces/live?work=all'
		);
		const resolving = within(canvas.getByText('Terminal shortcuts').closest('li')!);
		await expect(resolving.getByRole('img', { name: 'Working' })).toBeVisible();
		await expect(resolving.queryByText('Conflict')).toBeNull();
		const conflict = canvas.getByRole('link', { name: 'Conflicts — Room topics' });
		await expect(conflict).toHaveAttribute('href', '/workspaces/topic?work=819&section=pull');
		const diameter = conflict.getBoundingClientRect().height;
		await waitFor(() => expect(conflict.getBoundingClientRect().width).toBe(diameter));
		conflict.focus();
		await waitFor(() => expect(conflict.clientWidth).toBeGreaterThanOrEqual(conflict.scrollWidth));
		conflict.blur();
		const repo = within(canvas.getByRole('group', { name: 'geordi' }));
		await fireEvent.click(repo.getByRole('button', { name: 'Collapse geordi' }));
		for (const name of [
			'1 workspace waiting for your answer',
			'2 workspaces with problems',
			'1 workspace ready for review or merge'
		])
			await expect(repo.getByRole('img', { name })).toBeVisible();
		const other = within(canvas.getByRole('group', { name: 'chatto' }));
		await fireEvent.click(other.getByRole('button', { name: 'Collapse chatto' }));
		await expect(
			other.getByRole('img', { name: '2 workspaces ready for review or merge' })
		).toBeVisible();
		await expect(other.queryByRole('img', { name: /waiting for your answer/ })).toBeNull();
		const filter = canvas.getByRole('button', { name: /^Needs attention/ });
		await expect(filter).toHaveTextContent('7');
		await fireEvent.click(filter);
		await expect(filter).toHaveAttribute('aria-pressed', 'true');
		await waitFor(() => expect(canvas.getAllByRole('listitem')).toHaveLength(7));
		await expect(canvas.getByText('Storage format')).toBeVisible();
		await expect(canvas.queryByText('Terminal shortcuts')).toBeNull();
		await expect(canvas.queryByText('Mention picker')).toBeNull();
		await fireEvent.click(filter);
		await expect(filter).toHaveAttribute('aria-pressed', 'false');
		for (const name of ['geordi', 'chatto'])
			await fireEvent.click(canvas.getByRole('button', { name: 'Expand ' + name }));
		await expect(
			canvas.queryByRole('img', { name: /workspaces? (ready for|with problems|waiting for)/ })
		).toBeNull();
	}}
>
	{@render frame(
		{
			...nav,
			repos: [repo('geordi', 'geordi', 7), repo('sample', 'chatto', 5)],
			workspaces: [
				workspace('storage', 'Storage format', {
					outcome: 'asking',
					working: true,
					status: 'running'
				}),
				workspace('live', 'Live updates', {
					teamOpenPulls: 2,
					attentionPull: { number: '816', repoId: 'sample' },
					standing: failing
				}),
				workspace('review', 'Review toolbar', { reviewTree: 'child' }),
				workspace('terminal', 'Terminal shortcuts', {
					standing: conflictStanding,
					activeAction: 'resolve-conflicts',
					working: true,
					status: 'running',
					outcome: null
				}),
				workspace('docs', 'Update quickstart', { standing: merged }),
				workspace('history', 'Import history', { outcome: 'failed', failedSession: 'worker' }),
				workspace('tests', 'Test coverage'),
				workspace('search', 'Room search', {
					repoId: 'sample',
					teamOpenPulls: 1,
					pull: pullOf('817', 'Room search', 'search', 'main'),
					standing: ready
				}),
				workspace('topic', 'Room topics', {
					repoId: 'sample',
					teamOpenPulls: 1,
					pull: pullOf('819', 'Room topics', 'topics', 'main'),
					standing: conflictStanding
				}),
				workspace('checks', 'Mention picker', {
					repoId: 'sample',
					teamOpenPulls: 1,
					pull: pullOf('820', 'Mention picker', 'mentions', 'main'),
					standing: {
						label: 'Checks running',
						tone: 'neutral',
						icon: 'icon-[lucide--circle-dashed]',
						checks: null
					}
				}),
				workspace('icons', 'Reaction icons', { repoId: 'sample', reviewTree: 'icons' }),
				workspace('draft', 'Drafts on mobile', {
					repoId: 'sample',
					working: true,
					status: 'running',
					outcome: null
				})
			]
		},
		'/workspaces/review'
	)}
</Story>

<Story
	name="Folded repository attention"
	asChild
	play={async ({ canvas }) => {
		await fireEvent.click(canvas.getByRole('button', { name: 'Show snoozed workspaces' }));
		await waitFor(() => expect(canvas.getByText('Deferred question')).toBeVisible());
		await fireEvent.click(canvas.getByRole('button', { name: 'Collapse geordi' }));
		await expect(canvas.getByRole('img', { name: '1 workspace with problems' })).toBeVisible();
		await expect(
			canvas.getByRole('img', { name: '1 workspace ready for review or merge' })
		).toBeVisible();
		await expect(canvas.queryByRole('img', { name: /waiting for your answer/ })).toBeNull();
		const filter = canvas.getByRole('button', { name: /^Needs attention/ });
		await expect(filter).toHaveTextContent('2');
		await fireEvent.click(filter);
		await waitFor(() => expect(canvas.getAllByRole('listitem')).toHaveLength(2));
		await expect(canvas.getByText('Release notes')).toBeVisible();
		await expect(canvas.queryByText('Deferred question')).toBeNull();
		await fireEvent.click(canvas.getByRole('button', { name: 'Show snoozed workspaces' }));
		await expect(filter).toHaveAttribute('aria-pressed', 'false');
		await expect(canvas.getByRole('button', { name: 'Expand geordi' })).toBeVisible();
	}}
>
	{@render frame(
		{
			...nav,
			repos: [repo('geordi', 'geordi', 3)],
			workspaces: [
				workspace('plan', 'Release', {
					pull: pullOf('811', 'Release', 'release', 'main'),
					standing: failing
				}),
				workspace('child', 'Release notes', { parentId: 'plan', reviewTree: 'child' }),
				workspace('later', 'Deferred question', { outcome: 'asking', snoozedUntil: 'indefinitely' })
			]
		},
		'/'
	)}
</Story>

<Story
	name="Nothing needs attention"
	asChild
	play={async ({ canvas }) => {
		const filter = canvas.getByRole('button', { name: /^Needs attention/ });
		await expect(filter).toHaveAttribute('aria-label', 'Needs attention · 0 workspaces');
		await fireEvent.click(filter);
		await expect(canvas.getByText('Nothing needs your attention.')).toBeVisible();
		await fireEvent.click(canvas.getByRole('button', { name: 'Show all workspaces' }));
		await expect(canvas.getByText('Working on drafts')).toBeVisible();
	}}
>
	{@render frame(
		{
			...nav,
			workspaces: [
				workspace('busy', 'Working on drafts', {
					working: true,
					outcome: null,
					status: 'running',
					standing: failing
				})
			]
		},
		'/workspaces/busy'
	)}
</Story>
