<script module lang="ts">
	import { expect, fireEvent, waitFor, within } from 'storybook/test';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import type { WorkspaceStanding } from '@geordi/ui/actions';
	import type { Navigation } from '#lib/server/views.ts';
	import type { OutlineEntry } from '#lib/family.ts';
	import ContextMenu from '#lib/ui/ContextMenu.svelte';
	import Sidebar from './Sidebar.svelte';

	const { Story } = defineMeta({
		title: 'Geordi/Sidebar',
		component: Sidebar,
		beforeEach() {
			filters.activeOnly = true;
			focus.current = null;
			zoom.current = null;
			folded.current = [];
			arrived.current = false;
			loaded.current = false;
		}
	});

	type Item = Navigation['workspaces'][number];

	/** What is folded away: in the app, remembered in the browser. */
	const folded = $state({ current: [] as string[] });
	/** The repository shown alone: in the app, remembered in the browser too. */
	const focus = $state({ current: null as string | null });
	/** What is zoomed into: in the app, remembered in the browser too. */
	const zoom = $state({ current: null as string | null });

	const filters = $state({ activeOnly: true });
	/** Whether a workspace has come along since the story began. */
	const arrived = $state({ current: false });
	/** Whether navigation has arrived, in the story where it comes late. */
	const loaded = $state({ current: false });

	const ready: WorkspaceStanding = {
		label: 'Ready to merge',
		tone: 'ok',
		icon: 'icon-[lucide--circle-check]'
	};
	const failing: WorkspaceStanding = {
		label: 'Checks failing',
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
				actions: [{ id: 'merge-pull', label: 'Merge PR', icon: 'icon-[lucide--git-merge]' }]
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
		preferences: { identifyClaude: false },
		activeAgents: [],
		harnesses: null,
		items: []
	};

	/**
	 * The outline the navigation view would send (FDR-019): an item for each workspace, under
	 * its parent's (or where `under` puts it), and the `extra` items without workspaces.
	 */
	function withItems(
		nav: Navigation,
		extra: OutlineEntry[] = [],
		under: Record<string, string> = {}
	): Navigation {
		if (nav.items.length) return nav;
		return {
			...nav,
			items: [
				...extra,
				...nav.workspaces.map((each) => ({
					id: each.id,
					parentId: under[each.id] ?? each.parentId,
					text: each.title,
					done: false,
					workspace: true,
					repoId: each.repoId
				}))
			]
		};
	}
	const item = (
		id: string,
		text: string,
		parentId: string | null = null,
		repoId: string | null = null
	) => ({
		id,
		parentId,
		text,
		done: false,
		workspace: false,
		repoId
	});

	/** Workspaces under folders: a release, with folders in it. */
	const withPlainItems = (base: Navigation) =>
		withItems(
			base,
			[
				item('release', 'Release 0.9'),
				item('notes', 'Release notes', 'release'),
				item(
					'announce',
					'Announce it everywhere: the website, the newsletter, and every channel that people read',
					'release'
				)
			],
			{ failing: 'release' }
		);

	/** A tree with a workspace of another repository in it (FDR-016): listed with its root. */
	const acrossRepos: Navigation = {
		...nav,
		workspaces: [
			...nav.workspaces,
			workspace('abroad', 'Teach the sample parser the new syntax', {
				repoId: 'sample',
				parentId: 'failing'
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

{#snippet frame(nav: Navigation | undefined, path: string, lost = false)}
	<!-- as the layout holds it: in the frame, as tall as the window -->
	<div class="flex h-dvh max-h-full w-64 bg-frame p-2">
		<Sidebar
			nav={nav && withItems(nav)}
			{path}
			{folded}
			{focus}
			{zoom}
			bind:activeOnly={filters.activeOnly}
			{lost}
		/>
	</div>
{/snippet}

<Story
	name="Workspaces"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await expect(canvas.getByRole('link', { name: /^Raise light mode/ })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await expect(canvas.getByRole('img', { name: 'Delegated workspace' })).toHaveClass(
			'icon-[lucide--bot]'
		);
		// a repository without workspaces has no place here
		await expect(canvas.queryByText('no-workspaces')).toBeNull();
		await expect(canvas.queryByText('Reconnecting')).toBeNull();
	}}
>
	{@render frame(nav, '/workspaces/ready')}
</Story>

<Story
	name="By repository, above the folders"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const sample = canvas.getByRole('group', { name: 'sample-project' });
		const geordi = canvas.getByRole('group', { name: 'geordi' });
		// the repositories by name, then the folders
		const release = canvas.getByRole('textbox', { name: 'Release 0.9' });
		await expect(geordi.compareDocumentPosition(sample)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
		await expect(sample.compareDocumentPosition(release)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
		// a child in another repository stays with its parent; what is in a folder stays there
		await expect(within(geordi).getByText('Teach the sample parser the new syntax')).toBeVisible();
		await expect(within(sample).queryByText('Try out the new parser')).toBeNull();
		await expect(
			within(sample).getByText('A title that is far too long', { exact: false })
		).toBeVisible();

		const row = (title: string) => canvas.getByText(title, { exact: false }).closest('li')!;
		const middle = (target: Element) => {
			const rect = target.getBoundingClientRect();
			return rect.top + rect.height / 2;
		};
		// a workspace is nested under another repository's, from one list to the other
		const dragged = row('A title that is far too long');
		const target = row('Update the daemon protocol');
		await fireEvent.dragStart(dragged);
		await fireEvent.dragOver(target, { clientY: middle(target) });
		await expect(target.querySelector('.item')).toHaveClass('bg-hover');
		// and filed in a folder
		const folder = release.closest('li')!;
		await fireEvent.dragLeave(target.parentElement!, { relatedTarget: document.body });
		await fireEvent.dragOver(folder, { clientY: middle(folder) });
		await expect(folder.querySelector('.item')).toHaveClass('bg-hover');
		await fireEvent.dragEnd(dragged);
		// ended without a drop: nothing stays lit
		await waitFor(() => expect(folder.querySelector('.item')).not.toHaveClass('bg-hover'));

		// a folder of a repository is in its group, and one is written there from its heading
		await expect(within(sample).getByRole('textbox', { name: 'Parser plans' })).toBeVisible();
		await expect(
			sample.querySelector('button[aria-label="New folder in sample-project"]')
		).not.toBeNull();
		// a folder goes to the top of another repository's group: a line in the gap
		const plans = within(sample).getByRole('textbox', { name: 'Parser plans' }).closest('li')!;
		const first = row('Choose a storage engine');
		await fireEvent.dragStart(plans);
		await fireEvent.dragOver(first, { clientY: first.getBoundingClientRect().top + 1 });
		await expect(canvasElement.querySelectorAll('.row-drop-after, .row-drop-before')).toHaveLength(
			1
		);
		await fireEvent.dragEnd(plans);

		// a repository folds away
		await fireEvent.click(within(sample).getByRole('button', { expanded: true }));
		await waitFor(() =>
			expect(
				within(sample).queryByText('A title that is far too long', { exact: false })
			).toBeNull()
		);
	}}
>
	{@render frame(
		withItems(
			acrossRepos,
			[item('release', 'Release 0.9'), item('plans', 'Parser plans', null, 'sample')],
			{ plain: 'release' }
		),
		'/workspaces/ready'
	)}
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
		await expect(canvas.getByText('Release plan')).toHaveStyle({ fontSize: '16px' });
		await expect(
			rowActions('Release plan').parentElement!.getBoundingClientRect().height
		).toBeGreaterThan(28);
		for (const name of ['Write notes', 'Check build', 'Review logs', 'Test upgrade']) {
			await expect(canvas.getByText(name)).toHaveStyle({ fontSize: '13px' });
			await expect(rowActions(name).parentElement).toHaveStyle({ height: '28px' });
		}
		for (const name of ['Write notes', 'Check build', 'Review logs']) {
			await expect(rowActions(name).childElementCount).toBe(0);
		}
		await expect(
			within(rowActions('Test upgrade')).getByRole('img', { name: 'Working' })
		).toBeVisible();
	}}
>
	{@const merge = {
		id: 'merge-pull',
		label: 'Merge PR',
		icon: 'icon-[lucide--git-merge]'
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

<Story
	name="Inactive"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const activeOnly = canvas.getByRole('button', { name: 'Show only what is active' });
		await expect(activeOnly).toHaveAttribute('aria-pressed', 'true');
		await waitFor(() => expect(canvas.getByText('Choose a storage engine')).toBeVisible());
		await waitFor(() =>
			expect(canvas.queryByText('Scale live views and the event log')).toBeNull()
		);
		// put aside with the workspace whose agent started it
		await expect(canvas.queryByText('Review the daemon')).toBeNull();
		await fireEvent.click(canvas.getByRole('button', { name: 'Repository: All repositories' }));
		await fireEvent.click(await canvas.findByRole('option', { name: 'sample-project' }));
		await expect(canvas.getByText('Everything is done or put aside.')).toBeVisible();
		await fireEvent.click(activeOnly);
		await expect(activeOnly).toHaveAttribute('aria-pressed', 'false');
		await waitFor(() => expect(canvas.getByText('Try out the new parser')).toBeVisible());
		await fireEvent.click(canvas.getByRole('button', { name: 'Repository: sample-project' }));
		await fireEvent.click(await canvas.findByRole('option', { name: 'All repositories' }));
		await waitFor(() => expect(canvas.getByText('Review the daemon')).toBeVisible());
		await expect(canvas.getByRole('textbox', { name: 'Sessions' })).toBeVisible();
		await expect(canvas.queryByText('Retire the old parser')).toBeNull();
	}}
>
	{@render frame(
		withItems(
			{
				...nav,
				workspaces: nav.workspaces.map((w) =>
					w.id === 'working' || w.id === 'aide' || w.repoId === 'sample'
						? { ...w, inactive: true }
						: w
				)
			},
			[
				item('sessions', 'Sessions', null, 'geordi'),
				{
					...item('archived-parser', 'Retire the old parser', 'sessions', 'geordi'),
					workspace: true,
					done: true
				}
			]
		),
		'/'
	)}
</Story>

<Story
	name="Inactive, on screen"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		// the workspace on screen stays in the list, though it is inactive; what it started does not
		await waitFor(() =>
			expect(canvas.getByText('Scale live views and the event log')).toBeVisible()
		);
		await expect(canvas.queryByText('Review the daemon')).toBeNull();
	}}
>
	{@render frame(
		{
			...nav,
			workspaces: nav.workspaces.map((w) =>
				w.id === 'working' || w.id === 'aide' ? { ...w, inactive: true } : w
			)
		},
		'/workspaces/working'
	)}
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

<Story name="Waiting for navigation" asChild>
	{@render frame(undefined, '/', true)}
</Story>

<Story
	name="Reorder"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const row = (title: string) => canvas.getByText(title).closest('li')!;
		const first = row('Choose a storage engine');
		const target = row('Update the daemon protocol');
		await fireEvent.dragStart(first);
		// the gap above it, shown below the row before it
		await fireEvent.dragOver(target, { clientY: target.getBoundingClientRect().top + 1 });
		await expect(target.previousElementSibling).toHaveClass('row-drop-after');
		await fireEvent.dragEnd(first);
		await expect(canvasElement.querySelectorAll('.row-drop-after')).toHaveLength(0);
	}}
>
	{@render frame(nav, '/workspaces/ready')}
</Story>

<Story
	name="A tree across repositories"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		// under its parent, with its own repository's picture
		const row = canvas.getByText('Teach the sample parser the new syntax').closest('li')!;
		await expect(row.previousElementSibling).toHaveTextContent(
			'Guard shared worktrees from update and continue'
		);
		await expect(row.querySelector('img[src="/repos/sample/icon"]')).not.toBeNull();
		await expect(row.querySelector('.icon-\\[lucide--git-branch\\]')).toBeNull();
	}}
>
	{@render frame(acrossRepos, '/workspaces/abroad')}
</Story>

<Story
	name="Nest under another workspace"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const row = (title: string) => canvas.getByText(title).closest('li')!;
		const dragged = row('Choose a storage engine');
		const target = row('Update the daemon protocol');
		const middle = () => {
			const rect = target.getBoundingClientRect();
			return rect.top + rect.height / 2;
		};
		await fireEvent.dragStart(dragged);
		// onto its middle: under it, lit up, with no line
		await fireEvent.dragOver(target, { clientY: middle() });
		await expect(target.querySelector('.item')).toHaveClass('bg-hover');
		await expect(canvasElement.querySelectorAll('.row-drop-after, .row-drop-before')).toHaveLength(
			0
		);
		// above it: beside it, with a line in the gap
		await fireEvent.dragOver(target, { clientY: target.getBoundingClientRect().top + 1 });
		await expect(target.previousElementSibling).toHaveClass('row-drop-after');
		await expect(target.querySelector('.item')).not.toHaveClass('bg-hover');
		await fireEvent.dragEnd(dragged);
	}}
>
	{@render frame(nav, '/workspaces/ready')}
</Story>

<Story
	name="One line for a gap"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const row = (title: string) => canvas.getByText(title).closest('li')!;
		const dragged = row('Choose a storage engine');
		const upper = row('Raise light mode text contrast');
		const lower = row('Check every token in dark mode');
		const marked = () =>
			[...canvasElement.querySelectorAll('.row-drop-after, .row-drop-before')].map((each) => [
				each.getAttribute('data-row'),
				each.className.includes('after') ? 'after' : 'before',
				(each as HTMLElement).style.getPropertyValue('--drop-indent')
			]);
		await fireEvent.dragStart(dragged);
		const x = upper.getBoundingClientRect().left + 200;
		// the bottom of the row above, and the top of the row below: the same gap, one line
		await fireEvent.dragOver(upper, {
			clientX: x,
			clientY: upper.getBoundingClientRect().bottom - 1
		});
		const fromAbove = marked();
		await fireEvent.dragOver(lower, { clientX: x, clientY: lower.getBoundingClientRect().top + 1 });
		await expect(marked()).toEqual(fromAbove);
		await expect(fromAbove).toHaveLength(1);
		await fireEvent.dragEnd(dragged);
	}}
>
	{@render frame(nav, '/workspaces/ready')}
</Story>

<Story
	name="Drop at the end of a list"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const [list] = canvas.getAllByRole('list');
		const group = list;
		const rows = () => [...list.querySelectorAll(':scope > li[data-row]')];
		const last = rows().at(-1)! as HTMLElement;
		const below = () => last.getBoundingClientRect().bottom + 4;
		const line = () => list.querySelector(':scope > li.row-drop-after');

		// a nested workspace, below the last tree: last at the top, a line at full width
		const nested = canvas.getByText('Check every token in dark mode').closest('li')!;
		await fireEvent.dragStart(nested);
		await fireEvent.dragOver(group, { clientY: below() });
		await waitFor(() => expect(line()).toBe(last));
		// at the top level: its line goes all the way out
		await expect(last.style.getPropertyValue('--drop-indent')).toMatch(/\* 0\)$/);
		await fireEvent.dragLeave(group, { relatedTarget: document.body });
		await expect(line()).toBeNull();
		await fireEvent.dragEnd(nested);

		// the last one already stays where it is
		await fireEvent.dragStart(last);
		await fireEvent.dragOver(group, { clientY: below() });
		await expect(line()).toBeNull();
		await fireEvent.dragEnd(last);
	}}
>
	{@render frame(nav, '/workspaces/ready')}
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
	name="Items without workspaces"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const release = canvas.getByRole('textbox', { name: 'Release 0.9' });
		await expect(release).toHaveValue('Release 0.9');
		const row = (text: string) =>
			canvas.getByText(text, { selector: 'a span, a' }).closest('li')! as HTMLElement;
		// a workspace under an item without one sits in from it
		const releaseRow = release.closest('li')!;
		const failingRow = row('Guard shared worktrees from update and continue');
		await expect(failingRow.getBoundingClientRect().left).toBeGreaterThan(
			releaseRow.getBoundingClientRect().left
		);
		await expect(releaseRow.compareDocumentPosition(failingRow)).toBe(
			Node.DOCUMENT_POSITION_FOLLOWING
		);
		// a folder is never ticked off
		await expect(canvasElement.querySelector('button[aria-label^="Mark "]')).toBeNull();
		// as in Workflowy, a row is its sign and its text: nothing is added under it, or removed,
		// from buttons on it (Tab, its menu and its keys do that)
		const offered = (label: string) => canvasElement.querySelector(`button[aria-label="${label}"]`);
		await expect(offered('Remove Release notes')).toBeNull();
		await expect(
			canvasElement.querySelector('button[aria-label^="Add a folder under"]')
		).toBeNull();
		// what is under it folds from its sign
		const rowOf = (label: string) => offered(label)?.closest('li');
		for (const label of ['Collapse Release 0.9']) {
			const button = offered(label)!;
			await expect(button).not.toBeNull();
			await expect(rowOf(label)!.querySelector('.item')!.contains(button)).toBe(true);
		}
		// a long line is cut short here, to one line: the sidebar is read at a glance
		const long = canvas.getByRole('textbox', { name: /^Announce it everywhere/ });
		await expect(long.clientHeight).toBeLessThan(48);
		// it folds what is under it
		await fireEvent.click(canvas.getByRole('button', { name: 'Collapse Release 0.9' }));
		await waitFor(() =>
			expect(canvas.queryByRole('textbox', { name: 'Release notes' })).toBeNull()
		);
	}}
>
	{@render frame(withPlainItems(nav), '/workspaces/ready')}
</Story>

<Story
	name="Zoom into an item"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		// Cmd-. on a row zooms into it: its branch is all there is, under it as a heading
		// The row claims the shortcut before the app can zoom into the worktree on screen.
		const shortcut = new KeyboardEvent('keydown', {
			key: '.',
			code: 'Period',
			metaKey: true,
			bubbles: true,
			cancelable: true
		});
		canvas.getByRole('textbox', { name: 'Release 0.9' }).dispatchEvent(shortcut);
		await expect(shortcut.defaultPrevented).toBe(true);
		await expect(await canvas.findByRole('heading', { name: 'Release 0.9' })).toBeVisible();
		await expect(canvas.getByRole('textbox', { name: 'Release notes' })).toBeVisible();
		await waitFor(() => expect(canvas.queryByText('Choose a storage engine')).toBeNull());
		// zoomed in, the last line writes a new folder under what is zoomed into
		const fetched = window.fetch;
		const sent: string[] = [];
		window.fetch = (input, init) => {
			sent.push(`${input instanceof Request ? input.url : input} ${init?.body ?? ''}`);
			// never answered: what is asked is all that is looked at here
			return new Promise<Response>(() => {});
		};
		try {
			await fireEvent.click(canvas.getByRole('button', { name: 'New folder' }));
			await waitFor(() => expect(sent.some((request) => request.includes('addItem'))).toBe(true));
			// the payload names its parent: the folder zoomed into
			const { payload } = JSON.parse(
				sent.find((request) => request.includes('addItem'))!.split(' ')[1]
			);
			await expect(atob(payload)).toContain('"release"');
		} finally {
			window.fetch = fetched;
		}
		// its magnifying glass leads back out
		await fireEvent.click(canvas.getByRole('button', { name: 'Zoom out to Outline' }));
		await waitFor(() => expect(canvas.getByText('Choose a storage engine')).toBeVisible());
		await expect(canvas.queryByRole('heading', { name: 'Release 0.9' })).toBeNull();
		// a folder's magnifying glass, which shows while the row is pointed at, zooms into it too
		const glass = (name: string) =>
			waitFor(() => {
				const button = canvasElement.querySelector(`button[aria-label="Zoom into ${name}"]`);
				if (!button) throw new Error(`no magnifying glass on ${name}`);
				return button;
			});
		await fireEvent.click(await glass('Release 0.9'));
		await expect(await canvas.findByRole('heading', { name: 'Release 0.9' })).toBeVisible();
		await fireEvent.click(canvas.getByRole('button', { name: 'Zoom out to Outline' }));
		await waitFor(() => expect(canvas.queryByRole('heading', { name: 'Release 0.9' })).toBeNull());
		// and so does a repository heading's
		await fireEvent.click(await glass('sample-project'));
		await expect(await canvas.findByRole('heading', { name: 'sample-project' })).toBeVisible();
		await fireEvent.click(canvas.getByRole('button', { name: 'Zoom out to Outline' }));
		await waitFor(() =>
			expect(canvas.queryByRole('heading', { name: 'sample-project' })).toBeNull()
		);
		// Cmd-click (Ctrl-click elsewhere) zooms into a row too, a workspace's as well, rather
		// than opening its link; while Cmd is held, the cursor over a row says so
		const link = canvas.getByRole('link', { name: /^Guard shared worktrees/ });
		await fireEvent.keyDown(window, { key: 'Meta', metaKey: true, ctrlKey: true });
		await waitFor(() => expect(getComputedStyle(link).cursor).toBe('zoom-in'));
		await fireEvent.keyUp(window, { key: 'Meta' });
		await waitFor(() => expect(getComputedStyle(link).cursor).not.toBe('zoom-in'));
		const clicked = new MouseEvent('click', {
			bubbles: true,
			cancelable: true,
			metaKey: true,
			ctrlKey: true
		});
		link.dispatchEvent(clicked);
		await expect(clicked.defaultPrevented).toBe(true);
		await expect(
			await canvas.findByRole('heading', { name: /^Guard shared worktrees/ })
		).toBeVisible();
		// back out, level by level, to the whole outline
		for (let back; (back = canvas.queryByRole('button', { name: /^Zoom out to/ }));) {
			const label = back.getAttribute('aria-label')!;
			await fireEvent.click(back);
			await waitFor(() => expect(canvas.queryByRole('button', { name: label })).toBeNull());
		}
		// a repository's group is zoomed into from its heading, the same way: only it shows
		const heading = within(
			await canvas.findByRole('group', { name: 'sample-project' })
		).getAllByRole('button')[0];
		const onHeading = new MouseEvent('click', {
			bubbles: true,
			cancelable: true,
			metaKey: true,
			ctrlKey: true
		});
		heading.dispatchEvent(onHeading);
		await expect(onHeading.defaultPrevented).toBe(true);
		await expect(await canvas.findByRole('heading', { name: 'sample-project' })).toBeVisible();
		await waitFor(() => expect(canvas.queryByRole('group', { name: 'geordi' })).toBeNull());
		// zoomed in, a lit magnifying glass beside the filters leads all the way out
		await fireEvent.click(canvas.getByRole('button', { name: 'Show the whole outline' }));
		await waitFor(() => expect(canvas.getByRole('group', { name: 'geordi' })).toBeVisible());
		await expect(canvas.queryByRole('button', { name: 'Show the whole outline' })).toBeNull();
	}}
>
	{@render frame(withPlainItems(nav), '/workspaces/ready')}
</Story>

<Story
	name="Adding items"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		// the outline's last line is where something new is written
		const list = canvas.getAllByRole('list').at(-1)!;
		const last = [...list.querySelectorAll(':scope > li')].at(-1)!;
		await expect(
			within(last as HTMLElement).getByRole('button', { name: 'New folder' })
		).toBeVisible();
		// a row offers nothing to add under it: Tab and its menu do that
		await expect(
			canvasElement.querySelector('button[aria-label^="Add a folder under"]')
		).toBeNull();
		// Enter is done with a line and writes no new one; Backspace in an empty line removes nothing
		const fetched = window.fetch;
		const sent: string[] = [];
		window.fetch = (input) => {
			sent.push(String(input instanceof Request ? input.url : input));
			return new Promise<Response>(() => {});
		};
		try {
			const line = canvas.getByRole('textbox', { name: 'Release notes' });
			line.focus();
			await fireEvent.keyDown(line, { key: 'Enter' });
			await expect(line).not.toHaveFocus();
			await fireEvent.input(line, { target: { value: '' } });
			await fireEvent.keyDown(line, { key: 'Backspace' });
			await expect(canvas.queryByRole('dialog')).toBeNull();
			await expect(sent).toEqual([]);
		} finally {
			window.fetch = fetched;
		}
	}}
>
	{@render frame(withPlainItems(nav), '/workspaces/ready')}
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
	name="Remove a folder"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		// folders in it, and a workspace in use: it asks, and says what happens
		await fireEvent.contextMenu(canvas.getByRole('textbox', { name: 'Release 0.9' }));
		await fireEvent.click(await canvas.findByRole('menuitem', { name: 'Remove' }));
		const dialog = await canvas.findByRole('dialog');
		await waitFor(() => expect(within(dialog).getByText('Remove “Release 0.9”?')).toBeVisible());
		await expect(
			within(dialog).getByText(
				'The 2 folders in it are removed too, and its workspace in use moves up to where it was.'
			)
		).toBeInTheDocument();
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
		await expect(canvas.queryByRole('dialog')).toBeNull();
		await expect(canvas.getByRole('textbox', { name: 'Release 0.9' })).toBeVisible();
	}}
>
	{@render frame(withPlainItems(nav), '/workspaces/ready')}
	<ContextMenu />
</Story>
