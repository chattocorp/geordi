<script module lang="ts">
	import { expect, fn, waitFor, within } from 'storybook/test';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import Panes from '#lib/ui/Panes.svelte';
	import DiffView from '@geordi/ui/DiffView.svelte';
	import { open, singleGroup, type Layout } from '#lib/layout.ts';
	import Outline from '@geordi/ui/Outline.svelte';
	import Changes from '@geordi/ui/Changes.svelte';
	import Select from '#lib/ui/Select.svelte';
	import type { PullFile } from '@geordi/upstream';
	import ReviewToolbar from './ReviewToolbar.svelte';
	import ReviewDiff from './ReviewDiff.svelte';
	import { changesProps, pullComparison, localComparison } from './comparison.ts';
	import { draftComments, dropComments } from '#lib/review-draft.svelte.ts';
	import { setViewed } from '#lib/viewed.svelte.ts';

	const { Story } = defineMeta({ title: 'Geordi/Changes', component: Changes });
	/** The branch chosen in the story, until then the one it is compared with. */
	let base = $state<string>();
	const branches = ['main', 'release/2', 'geordi/fix-login'].map((value) => ({
		value,
		label: value
	}));
	const versions: Record<string, [string, string]> = {
		'src/index.ts': [
			"export { format } from './format';\n",
			"export { formatLabel } from './format';\n"
		],
		'src/format.ts': [
			'export const format = (name: string) => name;\n',
			'export const formatLabel = (name: string) => name.trim();\n'
		]
	};
	// a branch that moves a whole directory of recordings: far more rows than fit
	const many = Array.from({ length: 2000 }, (_, i) => ({
		path: `assets/audio/voices/${String(i).padStart(4, '0')}_nora.ogg`,
		from: `assets/sounds/voices/${String(i).padStart(4, '0')}_nora.ogg`,
		status: 'renamed' as const,
		added: 0,
		removed: 0
	}));
	const svg = (fill: string, shape: string) =>
		`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="${fill}"/>${shape}</svg>`)}`;
	/** The pictures the sections' icons stand for, as the forge would serve them. */
	const pictures: Record<string, string> = {
		'apps/web/static/favicon.svg': svg('#e8a33d', '<circle cx="8" cy="8" r="4" fill="#fff"/>'),
		'apps/api/logo.svg': svg('#5b6cff', '<path d="M4 8h8M8 4v8" stroke="#fff" stroke-width="2"/>')
	};
	const pending = {
		changes: null,
		unavailable: null,
		missing: false,
		upstream: null,
		config: null,
		release: null
	};
	const reviewPulls = [
		{ number: '42', title: 'Format repository labels', branch: 'feat/format-labels' },
		{ number: '41', title: 'Read repository labels', branch: 'feat/read-labels' }
	];
	const reviewWorkspace = 'storybook-pr-review';
	const formatFile: PullFile = {
		path: 'src/format.ts',
		status: 'modified',
		added: 1,
		removed: 1,
		version: 'format-v1',
		patch:
			'@@ -24 +24 @@\n-export const formatLabel = (label: string) => label;\n+export const formatLabel = (label: string) => label.trim();\n'
	};
	const reviewFiles: Record<string, PullFile[]> = {
		'42': [formatFile],
		'41': [
			formatFile,
			{
				path: 'src/labels.ts',
				status: 'added',
				added: 1,
				removed: 0,
				version: 'labels-v1',
				patch: '@@ -0,0 +1 @@\n+export const readLabels = () => [];\n'
			}
		]
	};
	const workspaceFile: PullFile = { path: 'scratch.ts', status: 'added', added: 1, removed: 0 };
</script>

<script lang="ts">
	/** The versions marked as viewed in the story, by path. */
	let marks = $state<Record<string, string>>({ 'src/format.ts': 'f1' });
	let selected = $state('');
	let few = $state(false);
	let unloaded = $state(false);
	let layout = $state.raw<Layout>(singleGroup(['Conversation']));
	let pickedPull = $state<string | null>('42');
	let openedPath = $state<string>();
	const scopedFiles = $derived(pickedPull ? reviewFiles[pickedPull] : [workspaceFile]);
	const review = $derived(
		pickedPull
			? pullComparison(
					reviewWorkspace,
					pickedPull,
					{ current: { files: scopedFiles, warning: null } },
					'main',
					reviewPulls.find((pull) => pull.number === pickedPull)?.branch
				)
			: localComparison(reviewWorkspace, 0, { files: scopedFiles, comparisonTarget: 'main' })
	);
</script>

<Story
	name="Review pull request changes"
	asChild
	loaders={[
		async () => {
			await import('@pierre/diffs');
			dropComments(
				reviewWorkspace,
				draftComments(reviewWorkspace).map(({ id }) => id)
			);
			for (const [pull, files] of Object.entries(reviewFiles)) {
				for (const file of files) setViewed(reviewWorkspace, file, false, pull);
			}
			return {};
		}
	]}
	play={async ({ canvas, canvasElement, userEvent }) => {
		const list = within(canvas.getByRole('region', { name: 'Changes' }));
		const format = () => list.getByRole('button', { name: /format\.ts/ });
		await userEvent.click(format());
		await expect(format()).toHaveAttribute('aria-current', 'true');
		const diff = () => canvasElement.querySelector('diffs-container')?.shadowRoot;
		const diffText = () => diff()?.querySelector('code')?.textContent ?? '';
		await waitFor(() => expect(diffText()).toContain('label.trim()'), { timeout: 5000 });
		const line = diff()?.querySelector<HTMLElement>(
			'[data-column-number="24"][data-line-type="change-addition"]'
		);
		await expect(line).toBeTruthy();
		await userEvent.hover(line!);
		const addComment = diff()?.querySelector<HTMLButtonElement>('[data-utility-button]');
		await expect(addComment).toBeTruthy();
		await userEvent.click(addComment!);
		await waitFor(() => expect(canvas.getByRole('textbox', { name: 'Comment' })).toHaveFocus());
		await userEvent.keyboard('Keep the original label.');
		await userEvent.click(canvas.getByRole('button', { name: 'Add comment' }));
		await expect(draftComments(reviewWorkspace)).toMatchObject([
			{ pull: '42', pullBranch: 'feat/format-labels', range: { start: 24 } }
		]);
		await userEvent.click(canvas.getByRole('checkbox', { name: 'Viewed: src/format.ts' }));
		await expect(canvas.getByRole('checkbox', { name: 'Viewed: src/format.ts' })).toBeChecked();
		await userEvent.click(canvas.getByRole('button', { name: /Changes to show: #42/ }));
		await userEvent.click(canvas.getByRole('option', { name: /#41/ }));
		await expect(format()).not.toHaveAttribute('aria-current');
		await expect(canvas.getByRole('checkbox', { name: 'Viewed: src/format.ts' })).not.toBeChecked();
		await userEvent.click(list.getByRole('button', { name: /format\.ts/ }));
		await waitFor(() => expect(diffText()).toContain('label.trim()'), { timeout: 5000 });
		await expect(canvas.queryByText('Keep the original label.')).not.toBeInTheDocument();
		const viewedButton = () => canvas.getByRole('button', { name: /^Viewed$/ });
		await userEvent.click(viewedButton());
		await waitFor(() => expect(diffText()).toContain('readLabels'), { timeout: 5000 });
		await expect(format()).not.toHaveAttribute('aria-current');
		await expect(list.getByRole('button', { name: /labels\.ts/ })).toHaveAttribute(
			'aria-current',
			'true'
		);
		await expect(canvas.getByRole('checkbox', { name: 'Viewed: src/format.ts' })).toBeChecked();
		await expect(viewedButton()).toHaveAttribute('aria-pressed', 'false');
		await userEvent.click(viewedButton());
		await expect(viewedButton()).toHaveAttribute('aria-pressed', 'true');
		await expect(diffText()).toContain('readLabels');
		await userEvent.click(viewedButton());
		await expect(viewedButton()).toHaveAttribute('aria-pressed', 'false');
		await expect(diffText()).toContain('readLabels');
		await userEvent.click(canvas.getByRole('button', { name: /Changes to show: #41/ }));
		await userEvent.click(canvas.getByRole('option', { name: 'Workspace changes' }));
		await expect(canvas.getByRole('button', { name: /scratch\.ts/ })).toBeVisible();
		await expect(canvas.queryByRole('button', { name: /labels\.ts/ })).not.toBeInTheDocument();
	}}
>
	<div class="grid h-80 grid-cols-3 gap-2 bg-frame p-2">
		<div class="col-span-2 sheet overflow-hidden">
			{#if pickedPull && openedPath}
				<div class="px-2">
					<ReviewToolbar
						comparison={review}
						path={openedPath}
						onopen={(path) => (openedPath = path)}
					/>
				</div>
				<ReviewDiff
					comparison={review}
					path={openedPath}
					loadDiff={() => {
						throw new Error('Expected a pull request');
					}}
				/>
			{/if}
		</div>
		<div class="sheet-quiet">
			<Changes
				{...changesProps(review)}
				activePath={openedPath}
				onopen={(path) => (openedPath = path)}
			>
				{#snippet scope()}
					<Select
						label="Changes to show"
						options={[
							{ value: '', label: 'Workspace changes' },
							...reviewPulls.map((p) => ({
								value: p.number,
								label: '#' + p.number + ' ' + p.title
							}))
						]}
						bind:value={
							() => pickedPull ?? '',
							(value) => {
								pickedPull = value || null;
								openedPath = undefined;
							}
						}
					/>
				{/snippet}
			</Changes>
		</div>
	</div>
</Story>

<Story
	name="Switch files in one diff tab"
	asChild
	play={async ({ canvas, userEvent }) => {
		const changes = canvas.getByRole('region', { name: 'Changes' });
		const currentRow = () => changes.querySelector('[aria-current="true"]');
		for (const name of ['index.ts', 'format.ts']) {
			const file = await canvas.findByRole('button', { name: new RegExp(name) });
			await userEvent.click(file);
			await expect(canvas.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true');
			await expect(canvas.getAllByRole('tab')).toHaveLength(2);
			await expect(currentRow()).toBe(file);
			await expect(file.parentElement).toHaveClass('item-active');
		}
		await userEvent.click(canvas.getByRole('radio', { name: 'As a tree' }));
		await expect(currentRow()).toHaveTextContent('format.ts');
		await userEvent.click(canvas.getByRole('tab', { name: 'Conversation' }));
		await expect(currentRow()).toBeNull();
		await userEvent.click(canvas.getByRole('tab', { name: 'format.ts' }));
		await expect(currentRow()).toHaveTextContent('format.ts');
		await userEvent.click(canvas.getByRole('button', { name: 'Close' }));
		await expect(currentRow()).toBeNull();
	}}
>
	<div class="grid h-80 grid-cols-3 gap-2 bg-frame p-2">
		<div class="col-span-2 flex sheet overflow-hidden">
			<Panes {layout} onchange={(next) => (layout = next)} closable={(id) => id === 'diff'}>
				{#snippet tab(id: string)}
					{@const path = id === 'diff' ? selected : undefined}
					{#if path}
						<span class="icon-[lucide--file-diff] size-3.5"></span>
						<span class="code-dense" title={path}>{path.split('/').at(-1)}</span>
					{:else}
						{id}
					{/if}
				{/snippet}
				{#snippet window(id: string)}
					{@const path = id === 'diff' ? selected : undefined}
					{#if path}
						<DiffView {path} old={versions[path][0]} new={versions[path][1]} />
					{/if}
				{/snippet}
			</Panes>
		</div>
		<div class="sheet-quiet">
			<Changes
				activePath={layout.kind === 'group' && layout.active === 'diff' ? selected : undefined}
				git={{
					...pending,
					changes: {
						branch: 'feature',
						comparisonTarget: 'main',
						uncommitted: 2,
						unpushed: null,
						landed: false,
						files: Object.keys(versions).map((path) => ({
							path,
							status: 'modified',
							added: 1,
							removed: 1
						}))
					}
				}}
				onopen={(path) => {
					selected = path;
					layout = open(layout, 'diff');
				}}
			/>
		</div>
	</div>
</Story>

<Story
	name="Waiting for local Git"
	args={{ git: pending, onopen: fn() }}
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('status')).toBeVisible();
	}}
/>

<Story
	name="Open a file while upstream is pending"
	args={{
		git: {
			...pending,
			changes: {
				branch: 'feature',
				comparisonTarget: 'main',
				uncommitted: 1,
				unpushed: null,
				landed: false,
				files: [{ path: 'message.txt', status: 'modified', added: 1, removed: 1 }]
			}
		},
		onopen: fn(),
		onopencombined: fn()
	}}
	play={async ({ canvas, userEvent, args }) => {
		await expect(canvas.getByText('main')).toBeVisible();
		await userEvent.click(await canvas.findByRole('button', { name: /message.txt/ }));
		await expect(args.onopen).toHaveBeenCalledWith('message.txt');
		await userEvent.click(canvas.getByRole('button', { name: 'Open combined diff' }));
		await expect(args.onopencombined).toHaveBeenCalledOnce();
	}}
/>

<Story
	name="Thousands of files"
	asChild
	play={async ({ canvas, userEvent }) => {
		await expect(await canvas.findByRole('button', { name: /0000_nora\.ogg/ })).toBeVisible();
		// only the first rows are drawn, in the list and in the tree
		await expect(canvas.getAllByRole('listitem').length).toBeLessThanOrEqual(200);
		await userEvent.click(canvas.getByRole('radio', { name: 'As a tree' }));
		await expect(canvas.getAllByRole('listitem').length).toBeLessThanOrEqual(200);
	}}
>
	<div class="flex h-96 w-80 flex-col">
		<Changes
			git={{
				...pending,
				changes: {
					branch: 'feature',
					comparisonTarget: 'main',
					uncommitted: 0,
					unpushed: null,
					landed: false,
					files: many
				}
			}}
			onopen={() => {}}
		/>
	</div>
</Story>

<Story
	name="A base to choose"
	asChild
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole('button', { name: 'Base branch: main' }));
		await userEvent.click(await canvas.findByRole('option', { name: 'release/2' }));
		await expect(canvas.getByRole('button', { name: 'Base branch: release/2' })).toBeVisible();
	}}
>
	<div class="flex h-96 w-80 flex-col">
		<Changes
			git={{
				...pending,
				changes: {
					branch: 'feature',
					comparisonTarget: 'main',
					uncommitted: 0,
					unpushed: null,
					landed: false,
					files: many.slice(0, 3)
				}
			}}
			onopen={() => {}}
		>
			{#snippet target(name)}
				<Select
					label="Base branch"
					options={branches}
					bind:value={() => base ?? name, (next) => (base = next)}
				>
					{#snippet trigger()}
						<span class="icon-[lucide--git-compare] size-3.5 shrink-0"></span>
						<span class="truncate text-ink">{base ?? name}</span>
					{/snippet}
				</Select>
			{/snippet}
		</Changes>
	</div>
</Story>

<Story
	name="Another workspace with fewer files"
	asChild
	play={async ({ canvas, userEvent }) => {
		await canvas.findByRole('button', { name: /0000_nora\.ogg/ });
		// in the tree, where a switch once broke the list
		await userEvent.click(canvas.getByRole('radio', { name: 'As a tree' }));
		await userEvent.click(canvas.getByRole('button', { name: 'Unload' }));
		await userEvent.click(canvas.getByRole('button', { name: 'Switch' }));
		await expect(await canvas.findByRole('button', { name: /message\.txt/ })).toBeVisible();
		await expect(canvas.queryByRole('button', { name: /0000_nora\.ogg/ })).toBeNull();
	}}
>
	<button type="button" onclick={() => ((few = !few), (unloaded = false))}>Switch</button>
	<button type="button" onclick={() => (unloaded = true)}>Unload</button>
	<div class="flex h-96 w-80 flex-col">
		<Changes
			git={unloaded
				? null
				: {
						...pending,
						changes: {
							branch: 'feature',
							comparisonTarget: 'main',
							uncommitted: 0,
							unpushed: null,
							landed: false,
							files: few
								? [
										{ path: 'message.txt', status: 'modified', added: 1, removed: 1 },
										{ path: 'other.txt', status: 'added', added: 1, removed: 0 }
									]
								: many
						}
					}}
			onopen={() => {}}
		/>
	</div>
</Story>

<!-- A file marked as viewed reads as put aside, until it changes again (FDR-023). -->
<Story
	name="Files marked as viewed"
	asChild
	play={async ({ canvas, userEvent }) => {
		const boxes = canvas.getAllByRole('checkbox', { name: /^Viewed: / });
		await expect(boxes.map((box) => box.getAttribute('aria-checked'))).toEqual(['true', 'false']);
		await userEvent.click(boxes[1]);
		await expect(boxes[1]).toHaveAttribute('aria-checked', 'true');
		// a file with no version can't be marked
		await expect(canvas.getAllByRole('checkbox')).toHaveLength(2);
	}}
>
	<div class="w-96">
		<Changes
			git={{
				...pending,
				changes: {
					branch: 'feature',
					comparisonTarget: 'main',
					uncommitted: 0,
					unpushed: null,
					landed: false,
					files: [
						{ path: 'src/format.ts', status: 'modified', added: 1, removed: 1, version: 'f1' },
						{ path: 'src/index.ts', status: 'modified', added: 1, removed: 1, version: 'i1' },
						{ path: 'vendor/huge.bin', status: 'added', added: null, removed: null }
					]
				}
			}}
			viewed={(file) => !!file.version && marks[file.path] === file.version}
			onviewed={(file, on) => {
				const { [file.path]: _, ...others } = marks;
				marks = on && file.version ? { ...others, [file.path]: file.version } : others;
			}}
			onopen={() => {}}
		/>
	</div>
</Story>

<Story name="Long paths in a narrow pane" asChild>
	<div class="w-80">
		<Changes
			git={{
				...pending,
				changes: {
					branch: 'feature',
					comparisonTarget: 'main',
					uncommitted: 0,
					unpushed: null,
					landed: false,
					files: [
						{
							path: 'docs/adr/ADR-124-atproto-handle-verification-needs-an-issuer.md',
							status: 'modified',
							added: 7,
							removed: 4
						},
						{
							path: 'docs/adr/very/deeply/nested/directories/INDEX.md',
							status: 'modified',
							added: 2,
							removed: 1
						},
						{ path: 'docs/GLOSSARY.md', status: 'modified', added: 3, removed: 1 },
						{ path: 'src/middleware/WindowWidths.ts', status: 'added', added: 18, removed: 0 }
					]
				}
			}}
			onopen={() => {}}
		/>
	</div>
</Story>

<Story
	name="Fold directories in the tree"
	asChild
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole('radio', { name: 'As a tree' }));
		const nested = await canvas.findByRole('button', { name: 'very/deeply/nested/directories' });
		await expect(nested).toHaveAttribute('aria-expanded', 'true');
		await expect(canvas.getByText('directories')).toHaveStyle({
			color: getComputedStyle(nested).color
		});
		await waitFor(() => expect(nested).toHaveTextContent(/^v\/.*directories$/));
		await expect(nested).toHaveStyle({ fontSize: '15px' });
		await expect(await canvas.findByRole('button', { name: /INDEX\.md/ })).toBeVisible();
		await userEvent.click(nested);
		await expect(nested).toHaveAttribute('aria-expanded', 'false');
		await expect(canvas.queryByRole('button', { name: /INDEX\.md/ })).toBeNull();
		await userEvent.click(canvas.getByRole('radio', { name: 'As a list' }));
		await expect(await canvas.findByRole('button', { name: /GLOSSARY\.md/ })).toBeVisible();
	}}
>
	<div class="w-60 sheet-quiet">
		<Changes
			git={{
				...pending,
				changes: {
					branch: 'feature',
					comparisonTarget: 'main',
					uncommitted: 0,
					unpushed: null,
					landed: false,
					files: [
						{ path: 'docs/adr/ADR-124-handles.md', status: 'added', added: 7, removed: 0 },
						{
							path: 'docs/adr/very/deeply/nested/directories/INDEX.md',
							status: 'modified',
							added: 2,
							removed: 1
						},
						{ path: 'docs/GLOSSARY.md', status: 'deleted', added: 0, removed: 3 },
						{ path: 'README.md', status: 'modified', added: 1, removed: 1 }
					]
				}
			}}
			onopen={() => {}}
		/>
	</div>
</Story>

<Story
	name="Sections of the repository"
	asChild
	play={async ({ canvas, userEvent }) => {
		const forge = canvas.getByRole('button', { name: /Forge/ });
		const other = canvas.getByRole('button', { name: /Other/ });
		await expect(getComputedStyle(forge.closest('li')!, '::before').content).toBe('none');
		await expect(getComputedStyle(other.closest('li')!, '::before').width).toBe(
			`${other.closest('.scroller')!.clientWidth}px`
		);
		await expect(other.closest('li')).toHaveStyle({ marginBlockStart: '16px' });
		await expect(canvas.getByRole('button', { name: /\+page\.svelte/ })).toBeVisible();
		await userEvent.click(forge);
		await expect(forge).toHaveAttribute('aria-expanded', 'false');
		// folded, it says how much changed in it, all its files together
		await expect(forge.parentElement!).toHaveTextContent(/\+16\s*−4/);
		await expect(canvas.queryByRole('button', { name: /\+page\.svelte/ })).toBeNull();
		// the tree is drawn within each section
		await userEvent.click(canvas.getByRole('radio', { name: 'As a tree' }));
		await expect(canvas.getByRole('button', { name: 'docs/adr' })).toBeVisible();
		await userEvent.click(forge);
		await expect(canvas.getByRole('button', { name: 'apps/web/src' })).toBeVisible();
	}}
>
	<div class="w-80 sheet-quiet">
		<Changes
			sections={[
				{ path: 'apps/web', title: 'Forge' },
				{ path: 'apps/daemon', title: 'Daemon' },
				{ path: 'docs', title: 'Documentation' }
			]}
			git={{
				...pending,
				changes: {
					branch: 'feature',
					comparisonTarget: 'main',
					uncommitted: 0,
					unpushed: null,
					landed: false,
					files: [
						{ path: 'apps/web/src/routes/+page.svelte', status: 'modified', added: 12, removed: 3 },
						{ path: 'apps/web/src/lib/server/app.ts', status: 'modified', added: 4, removed: 1 },
						{ path: 'apps/daemon/src/config.ts', status: 'modified', added: 40, removed: 6 },
						{ path: 'apps/daemon/src/config.spec.ts', status: 'modified', added: 31, removed: 0 },
						{ path: 'docs/adr/ADR-012-map.md', status: 'added', added: 24, removed: 0 },
						{ path: 'README.md', status: 'modified', added: 2, removed: 1 }
					]
				}
			}}
			onopen={() => {}}
		/>
	</div>
</Story>

<Story
	name="Sections with pictures"
	asChild
	play={async ({ canvas }) => {
		// a section with a picture shows it; one whose picture can't be shown has its chevron
		const web = canvas.getByRole('button', { name: /Web app/ });
		await waitFor(() => expect(web.querySelector('img')).toBeVisible());
		const docs = canvas.getByRole('button', { name: /Documentation/ });
		await waitFor(() => expect(docs.querySelector('img')).toBeNull());
	}}
>
	{@render picturedSections()}
</Story>

<Story
	name="Outline sections with pictures"
	asChild
	play={async ({ canvas, userEvent }) => {
		const web = canvas.getByRole('button', { name: /Web app/ });
		await waitFor(() => expect(web.querySelector('img')).toBeVisible());
		const icon = web.querySelector('img')!.getBoundingClientRect();
		const file = canvas.getByTitle('Modified: apps/web/src/routes/+page.svelte');
		const status = file.querySelector('[aria-label="Modified"]')!.getBoundingClientRect();
		await expect(status.left).toBeCloseTo(icon.left);
		await expect(status.width).toBeCloseTo(icon.width);
		await userEvent.click(web);
		await expect(web).toHaveAttribute('aria-expanded', 'false');
		await expect(web.querySelector('img')).toBeVisible();
		await expect(web.querySelector('[aria-hidden="true"]')).toBeVisible();
		await userEvent.click(web);
		const docs = canvas.getByRole('button', { name: /Documentation/ });
		await waitFor(() => expect(docs.querySelector('img')).toBeNull());
	}}
>
	<Outline>{@render picturedSections()}</Outline>
</Story>

{#snippet picturedSections()}
	<div class="w-80 sheet-quiet">
		<Changes
			sections={[
				{ path: 'apps/web', title: 'Web app', icon: 'apps/web/static/favicon.svg' },
				{ path: 'apps/api', title: 'API', icon: 'apps/api/logo.svg' },
				{ path: 'docs', title: 'Documentation', icon: 'docs/missing.svg' }
			]}
			picture={(path) => pictures[path] ?? 'data:,'}
			git={{
				...pending,
				changes: {
					branch: 'feature',
					comparisonTarget: 'main',
					uncommitted: 0,
					unpushed: null,
					landed: false,
					files: [
						{ path: 'apps/web/src/routes/+page.svelte', status: 'modified', added: 12, removed: 3 },
						{ path: 'apps/api/src/server.ts', status: 'modified', added: 4, removed: 1 },
						{ path: 'docs/adr/ADR-012-map.md', status: 'added', added: 24, removed: 0 },
						{ path: 'README.md', status: 'modified', added: 2, removed: 1 }
					]
				}
			}}
			onopen={() => {}}
		/>
	</div>
{/snippet}

<Story
	name="Remembered folds"
	args={{
		sections: [{ path: 'docs', title: 'Documentation' }],
		folds: { sections: ['docs'], dirs: [] },
		git: {
			...pending,
			changes: {
				branch: 'feature',
				comparisonTarget: 'main',
				uncommitted: 0,
				unpushed: null,
				landed: false,
				files: [
					{ path: 'docs/adr/ADR-012-map.md', status: 'added', added: 24, removed: 0 },
					{ path: 'README.md', status: 'modified', added: 2, removed: 1 }
				]
			}
		},
		onopen: fn()
	}}
	play={async ({ canvas, userEvent }) => {
		const docs = canvas.getByRole('button', { name: /Documentation/ });
		await expect(docs).toHaveAttribute('aria-expanded', 'false');
		await expect(canvas.queryByRole('button', { name: /ADR-012/ })).toBeNull();
		await userEvent.click(docs);
		await expect(canvas.getByRole('button', { name: /ADR-012/ })).toBeVisible();
	}}
/>

<Story name="No changes yet" asChild>
	<div class="flex h-96 w-80 flex-col">
		<Changes
			git={{
				...pending,
				changes: {
					branch: 'feature',
					comparisonTarget: 'main',
					uncommitted: 0,
					unpushed: null,
					landed: false,
					files: []
				}
			}}
			onopen={() => {}}
		/>
	</div>
</Story>
