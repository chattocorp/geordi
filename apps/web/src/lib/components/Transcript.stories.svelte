<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import Markdown from './Markdown.svelte';
	import ContextMenu from '#lib/ui/ContextMenu.svelte';
	import { expect, fireEvent, fn, userEvent, waitFor, within } from 'storybook/test';
	import type { Details, Source, ToolEntry } from '@geordi/ui/tools';
	import { setChangedFiles } from '#lib/changedFiles.ts';
	import PatchView from './PatchView.svelte';
	import TurnWindow from './workspace/TurnWindow.svelte';
	import AgentMessage from '@geordi/ui/AgentMessage.svelte';
	import AgentText from '@geordi/ui/AgentText.svelte';
	import UserMessage from '@geordi/ui/UserMessage.svelte';
	import ToolGroup from '@geordi/ui/ToolGroup.svelte';

	const { Story } = defineMeta({ title: 'Geordi/Transcript' });

	// Wait for the lazy parser before timing assertions about the rendered patch.
	async function loadDiffParser() {
		await import('@pierre/diffs');
		return {};
	}

	// As SvelteKit's queries behave: one per source, which keeps its failure until asked again.
	class DetailsQuery {
		current = $state.raw<Details>();
		error = $state.raw<unknown>();
		loading = $state(false);
		#answers: (Details | Error)[];
		constructor(...answers: (Details | Error)[]) {
			this.#answers = answers;
			this.refresh().catch(() => {});
		}
		async refresh() {
			this.loading = true;
			const answer = this.#answers.shift();
			if (!answer) return; // still on its way
			await Promise.resolve();
			this.loading = false;
			if (answer instanceof Error) throw (this.error = answer);
			this.error = undefined;
			this.current = answer;
		}
	}
	let queries: Record<number, DetailsQuery> = {};
	function resetQueries() {
		const gone = () => new Error('The forge is restarting');
		queries = {
			2: new DetailsQuery({
				input: 'git status --short && git diff --stat',
				output: 'M src/changes.ts'
			}),
			4: new DetailsQuery(),
			6: new DetailsQuery(gone(), gone(), { output: 'Here after all' }),
			8: new DetailsQuery(gone(), gone(), { diff: edits[0].diff })
		};
	}
	const loadDetails = fn((source: Source) => queries[(source.output ?? source.diff)!]);
	const leftOut: ToolEntry[] = [
		'Check the changes',
		'Wait for the answer',
		'Read what is gone'
	].map((title, i) => ({
		id: String(i),
		name: 'Bash',
		title,
		input: '',
		output: '',
		isError: false,
		source: { input: 2 * i + 1, output: 2 * i + 2 }
	}));
	let reviewing = $state(false);
	let watched = $state.raw(leftOut[0]);
	const openDiff = fn();
	const openSource = fn();
	const openFolder = fn();
	const openPage = fn();
	const openFile = fn();
	const download = fn();
	const reveal = fn();
	const FOLDERS = new Set(['.', 'assets/audio']);
	const FILES = new Set(['.context/buttons-dark.png', 'README.md']);
	const reply = [
		'## What I changed',
		'',
		'The **changes pane** now ignores submodules. Two things to know:',
		'',
		'- `git diff` no longer looks inside nested repositories.',
		'- A [regression test](https://example.com) covers it.',
		'',
		'```ts',
		"const SAFE = ['--no-ext-diff', '--no-textconv', '--ignore-submodules=all'];",
		'```',
		'',
		'> Images in agent output become plain links: ![chart](https://example.com/chart.png)'
	].join('\n');

	const at = '2026-11-14T12:00:00Z';
	const tools = [
		{
			kind: 'tool' as const,
			id: '1',
			name: 'shell',
			input: 'git status',
			output: 'nothing to commit',
			isError: false,
			at
		},
		{
			kind: 'tool' as const,
			id: '2',
			name: 'Read',
			input: '{"file_path":"/work/src/changes.ts"}',
			output: 'export function changes() {}',
			isError: false,
			at
		},
		{
			kind: 'tool' as const,
			id: '3',
			name: 'shell',
			input: 'pnpm test',
			output: '1 failed',
			isError: true,
			at
		},
		{
			kind: 'tool' as const,
			id: '4',
			name: 'shell',
			input: 'pnpm build',
			output: null,
			isError: false,
			at
		}
	];

	/** Tool calls as agents describe them over ACP: a kind, a title, the files they touch. */
	const described = [
		{
			kind: 'tool' as const,
			id: 'a',
			name: 'Read',
			input: '{"file_path":"/work/src/changes.ts","offset":40,"limit":20}',
			toolKind: 'read' as const,
			title: 'Read /work/src/changes.ts (40 - 59)',
			locations: [{ path: '/work/src/changes.ts', line: 40 }],
			output: 'export function changes() {}',
			isError: false,
			at
		},
		{
			kind: 'tool' as const,
			id: 'b',
			name: 'Grep',
			input: '{"pattern":"ignore-submodules","path":"/work/src"}',
			toolKind: 'search' as const,
			title: 'grep "ignore-submodules" /work/src',
			locations: [{ path: '/work/src' }],
			output: 'src/git.ts',
			isError: false,
			at
		},
		{
			kind: 'tool' as const,
			id: 'c',
			name: 'Edit',
			input: '{"file_path":"/work/src/git.ts","old_string":"a","new_string":"b"}',
			toolKind: 'edit' as const,
			title: 'Edit /work/src/git.ts',
			locations: [{ path: '/work/src/git.ts', line: 12 }],
			output: '',
			isError: false,
			at
		},
		{
			kind: 'tool' as const,
			id: 'd',
			name: 'exec_command',
			input: '{"command":"pnpm test","cwd":"/work"}',
			toolKind: 'execute' as const,
			title: 'pnpm test',
			output: '1 failed',
			isError: true,
			at
		},
		{
			kind: 'tool' as const,
			id: 'e',
			name: 'exec_command',
			input: '{"command":"ls -la","cwd":"/work"}',
			toolKind: 'read' as const,
			title: 'List files',
			output: null,
			isError: false,
			at
		}
	];

	const notes = '/work/notes.md';
	const edits = [
		{
			kind: 'tool' as const,
			id: 'e1',
			name: 'Edit',
			input: JSON.stringify({ file_path: notes, old_string: 'one', new_string: 'two' }),
			output: '[{"type":"diff"}]',
			isError: false,
			at,
			diff: {
				files: [{ operation: 'modify', path: notes, fileType: 'text' }],
				patch: [
					`diff --git ${notes} ${notes}`,
					`--- ${notes}`,
					`+++ ${notes}`,
					'@@ -1,4 +1,4 @@',
					' # Notes',
					' ',
					'-- one',
					'+- two',
					' - three',
					''
				].join('\n')
			}
		},
		{
			kind: 'tool' as const,
			id: 'e2',
			name: 'Editing files',
			input: '',
			output: '',
			isError: false,
			at,
			diff: {
				files: [
					{ operation: 'add', path: '/work/src/greet.ts', fileType: 'text' },
					{ operation: 'move', oldPath: '/work/old.txt', path: '/work/new.txt' },
					{ operation: 'add', path: '/work/logo.png', fileType: 'binary' }
				],
				patch: [
					'diff --git /work/src/greet.ts /work/src/greet.ts',
					'new file mode 100644',
					'--- /dev/null',
					'+++ /work/src/greet.ts',
					'@@ -0,0 +1,3 @@',
					'+export function greet(name: string) {',
					'+\treturn `Hello, ${name}!`;',
					'+}',
					''
				].join('\n')
			}
		},
		{
			kind: 'tool' as const,
			id: 'e3',
			name: 'Write',
			input: JSON.stringify({ file_path: '/work/data.json' }),
			output: '',
			isError: false,
			at,
			diff: {
				files: [{ operation: 'add', path: '/work/data.json', fileType: 'text' }],
				tooLarge: true
			}
		}
	];

	/** A picture a turn changed, in the daemon's form: a circle of one colour. */
	const logo = (fill: string) => ({
		mediaType: 'image/svg+xml' as const,
		data: btoa(
			`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><circle cx="80" cy="80" r="64" fill="${fill}"/></svg>`
		)
	});
</script>

<script lang="ts">
	import WindowTools from './workspace/WindowTools.svelte';
	import type { FileTools, OnTools } from './workspace/window-tools.svelte.ts';

	let wrapped = $state(false);
	const wrap = {
		get current() {
			return wrapped;
		},
		set current(value: boolean) {
			wrapped = value;
		}
	};
	let turnTools = $state.raw<FileTools[]>([]);
	const ontools: OnTools = (tools) => {
		turnTools = [...turnTools, tools];
		return () => (turnTools = turnTools.filter((other) => other !== tools));
	};

	const workspace = setChangedFiles({
		root: '/work',
		paths: new Set(['src/git.ts']),
		open: openDiff,
		openSource,
		kindOf: async (path) => (FOLDERS.has(path) ? 'folder' : FILES.has(path) ? 'file' : null),
		download,
		reveal,
		openFolder,
		openPage,
		openFile
	});
</script>

<Story
	name="File link menu"
	asChild
	play={async ({ canvas }) => {
		await fireEvent.contextMenu(canvas.getByText('Report'));
		await fireEvent.click(await canvas.findByRole('menuitem', { name: 'Download' }));
		await expect(download).toHaveBeenCalledWith('reports/a b.pdf');
		await fireEvent.contextMenu(canvas.getByText('Source'));
		await fireEvent.click(await canvas.findByRole('menuitem', { name: 'Show in Finder' }));
		await expect(reveal).toHaveBeenCalledWith('src/git.ts');
		await fireEvent.contextMenu(canvas.getByText('Report'));
		await expect(await canvas.findByRole('menuitem', { name: 'Copy path' })).toBeVisible();
		await expect(canvas.queryByRole('menuitem', { name: 'Open in default app' })).toBeNull();
	}}
>
	<Markdown text="[`Report`](reports/a%20b.pdf) and [Source](/work/src/git.ts:42)" />
	<ContextMenu />
</Story>

<Story
	name="File link menu in the desktop app"
	asChild
	beforeEach={() => {
		const desktop = window as { geordiDesktop?: object };
		desktop.geordiDesktop = {};
		return () => delete desktop.geordiDesktop;
	}}
	play={async ({ canvas }) => {
		openFile.mockClear();
		await waitFor(() =>
			expect(canvas.getByRole('button', { name: 'takes' })).toHaveAttribute('data-folder')
		);
		for (const name of ['script', 'page', 'takes']) {
			await fireEvent.contextMenu(canvas.getByRole('button', { name }));
			await expect(await canvas.findByRole('menuitem', { name: 'Copy path' })).toBeVisible();
			await expect(canvas.queryByRole('menuitem', { name: 'Open in default app' })).toBeNull();
		}
		await fireEvent.contextMenu(canvas.getByRole('button', { name: 'whatever.png' }));
		await fireEvent.click(await canvas.findByRole('menuitem', { name: 'Open in default app' }));
		await expect(openFile).toHaveBeenCalledWith('.context/whatever.png');
	}}
>
	<Markdown
		text="[whatever.png](.context/whatever.png), a [script](run.command), a [page](index.html) and the [takes](assets/audio)"
	/>
	<ContextMenu />
</Story>

<Story
	name="Local links that cannot open"
	asChild
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('link', { name: 'the settings' })).toBeVisible();
		await expect(canvas.getAllByRole('link')).toHaveLength(1);
		await expect(canvas.queryByRole('button')).toBeNull();
		await expect(canvas.getByText('/tmp/shot.png')).toBeVisible();
	}}
>
	<Markdown
		text="Another worktree has [the notes](../other/notes.md), and [the shot](/tmp/shot.png) is outside too. See [the settings](/settings/general)."
	/>
</Story>

<Story
	name="file:// links"
	asChild
	play={async ({ canvas }) => {
		userEvent.setup();
		openSource.mockClear();
		openFolder.mockClear();
		reveal.mockClear();
		const choose = async (link: string, name: string) => {
			await fireEvent.contextMenu(canvas.getByRole('button', { name: link }));
			await fireEvent.click(await canvas.findByRole('menuitem', { name }));
		};
		await userEvent.click(canvas.getByRole('button', { name: 'Open the prototype' }));
		await expect(openSource).toHaveBeenCalledWith('.context/ff314/index.html', undefined);
		await choose('Open the prototype', 'Open in browser');
		await expect(openPage).toHaveBeenCalledWith('.context/ff314/index.html', '#1/4/0');
		await choose('Open the prototype', 'Copy path');
		await expect(await navigator.clipboard.readText()).toBe('/work/.context/ff314/index.html');

		await waitFor(() =>
			expect(canvas.getByRole('button', { name: 'the takes' })).toHaveAttribute('data-folder')
		);
		await choose('the takes', 'Open');
		await expect(openFolder).toHaveBeenCalledWith('assets/audio');
		await choose('the takes', 'Show in Finder');
		await expect(reveal).toHaveBeenCalledWith('assets/audio');
		await fireEvent.contextMenu(canvas.getByRole('button', { name: 'the takes' }));
		await expect(await canvas.findByRole('menuitem', { name: 'Copy path' })).toBeVisible();
		await expect(canvas.queryByRole('menuitem', { name: 'Download' })).toBeNull();
	}}
>
	<Markdown
		text="[Open the prototype](file:///work/.context/ff314/index.html#1/4/0), listen to [the takes](file:///work/assets/audio), or read [the system log](file:///var/log/system.log)."
	/>
	<ContextMenu />
</Story>

<Story
	name="Relative file link"
	asChild
	play={async ({ canvas }) => {
		openDiff.mockClear();
		const file = canvas.getByRole('button', { name: 'changes.ts' });
		await expect(file).toHaveAttribute('title', 'View the diff');
		await userEvent.click(file);
		await expect(openDiff).toHaveBeenCalledWith('src/changes.ts');
	}}
>
	<Markdown
		text="Review the changes in [`changes.ts`](./src/changes.ts &quot;View the diff&quot;)."
	/>
</Story>

<Story
	name="Folder link"
	asChild
	play={async ({ canvas }) => {
		openFolder.mockClear();
		const folder = await canvas.findByRole('button', { name: 'assets/audio/' });
		await expect(folder).toHaveAttribute('title', 'Open this folder');
		await userEvent.click(folder);
		await expect(openFolder).toHaveBeenCalledWith('assets/audio');
		await expect(canvas.getByRole('button', { name: 'the worktree' })).toBeInTheDocument();
		await expect(canvas.queryByRole('button', { name: 'mistake/' })).toBeNull();
	}}
>
	<Markdown
		text="The new takes are under `assets/audio/`, in `mistake/` and `orders/`. Everything else is in [the worktree](/work/)."
	/>
</Story>

<Story
	name="File in the worktree"
	asChild
	play={async ({ canvas }) => {
		openSource.mockClear();
		const file = await canvas.findByRole('button', { name: '.context/buttons-dark.png' });
		await expect(file).toHaveAttribute('title', 'Open this file');
		await userEvent.click(file);
		await expect(openSource).toHaveBeenCalledWith('.context/buttons-dark.png', undefined);
		await userEvent.click(await canvas.findByRole('button', { name: 'README.md:12' }));
		await expect(openSource).toHaveBeenCalledWith('README.md', 12);
		await expect(canvas.queryByRole('button', { name: 'missing.ts' })).toBeNull();
	}}
>
	<Markdown
		text="The dark-mode version is at `.context/buttons-dark.png`. See `README.md:12`, not `missing.ts`."
	/>
</Story>

<Story name="User message" asChild>
	<div class="max-w-2xl sheet p-4">
		<UserMessage text="BTW why would we do the third one after the release?" />
	</div>
</Story>

<Story name="Agent reply" asChild>
	<div class="max-w-2xl space-y-6">
		<UserMessage text="What changed?" />
		<AgentMessage agent="claude">
			<AgentText text={reply}><Markdown text={reply} /></AgentText>
		</AgentMessage>
	</div>
</Story>

<Story name="Inline code" asChild>
	<div class="max-w-2xl">
		<Markdown
			text="The `start_agent` tool returns the workspace ID. The route lives in `apps/web/src/routes/workspaces/[id]/+page.svelte`. Open the [example workspace](/workspaces/example) at [`/workspaces/example`](/workspaces/example)."
		/>
	</div>
</Story>

<Story name="Earlier messages are dimmed" asChild>
	<div class="max-w-2xl space-y-6">
		<Markdown text="I’ll check the **changes pane** and its `git diff` command." dimmed />
		<ToolGroup {workspace} {PatchView} tools={tools.slice(0, 2)} cwd="/work" />
		<Markdown text="The command includes submodules. I’ll update it and run the checks." dimmed />
		<Markdown text={reply} />
	</div>
</Story>

<Story name="Stacked tool calls" asChild>
	<div class="max-w-xs sheet p-3">
		<ToolGroup
			tools={[0, 1, 0, 0, 0, 0, 2, 2, 0, 0, 0, 2, 0, 3].map((sample, i) => ({
				...tools[sample],
				id: String(i)
			}))}
			live
		/>
	</div>
</Story>

<!-- As recorded before Geordi kept what agents say of a tool call: its name and input. -->
<Story
	name="Tool calls"
	asChild
	play={async ({ canvasElement }) => {
		const summary = canvasElement.querySelector('summary')!;
		const firstRow = Array.from(summary.querySelectorAll('[role="img"]'));
		const [first, second] = firstRow.map((tile) => tile.getBoundingClientRect());
		await expect(second.left).toBeLessThan(first.right);
		await expect(firstRow[0].firstElementChild!.getBoundingClientRect().right).toBeLessThanOrEqual(
			second.left
		);
		await expect(firstRow.map((icon) => icon.getAttribute('aria-label'))).toEqual([
			'shell git status',
			'Read src/changes.ts',
			'shell pnpm test, failed',
			'shell pnpm build'
		]);
		await expect(firstRow.filter((icon) => icon.classList.contains('text-danger'))).toEqual([
			firstRow[2]
		]);
		await expect(summary.querySelector('[aria-hidden="true"]')).toBeNull();
		const running = canvasElement.querySelectorAll('summary [role="img"][data-live]');
		await expect(Array.from(running, (icon) => icon.getAttribute('aria-label'))).toEqual([
			'shell pnpm build, running',
			'shell git status, running in the background'
		]);
		await expect(getComputedStyle(running[0], '::before').paddingTop).toBe('1.5px');
		const liveSummary = running[0].closest('summary')!;
		await expect(summary.querySelector('[role=tooltip], [title]')).toBeNull();
		const collapsedLeft = liveSummary.querySelector('[role="img"]')!.getBoundingClientRect().left;
		await userEvent.click(liveSummary);
		const group = liveSummary.closest('details')!;
		await expect(liveSummary.querySelector('[role="img"]')).toBeNull();
		await expect(liveSummary).toHaveAccessibleName('Collapse tool calls');
		const list = liveSummary.nextElementSibling!;
		await expect(list.getBoundingClientRect().left).toBe(collapsedLeft);
		await expect(liveSummary.getBoundingClientRect().left).toBeGreaterThanOrEqual(collapsedLeft);
		const style = getComputedStyle(list);
		await expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
		await expect(style.boxShadow).toBe('none');
		const command = within(group).getByText('pnpm build');
		await expect(command).toBeVisible();
		await expect(command.closest('summary')!.querySelector('[data-live]')).toBeVisible();
		await userEvent.tab();
		const firstCall = within(group).getByText('git status').closest('summary')!;
		await expect(firstCall).toHaveFocus();
		await userEvent.click(firstCall);
		await expect(within(group).getByText('nothing to commit')).toBeVisible();
		await userEvent.tab({ shift: true });
		await expect(liveSummary).toHaveFocus();
		await userEvent.click(liveSummary);
		await expect(group).not.toHaveAttribute('open');
		await userEvent.click(summary);
		await expect(summary.parentElement).toHaveAttribute('open');
		await userEvent.click(summary);
		await expect(summary.parentElement).not.toHaveAttribute('open');
	}}
>
	<div class="max-w-2xl space-y-6 sheet p-4">
		<!-- over: what was used; a click shows the calls -->
		<ToolGroup {workspace} {PatchView} {tools} cwd="/work" />
		<!-- under way: the tool that is running -->
		<ToolGroup {workspace} {PatchView} {tools} cwd="/work" live />
		<!-- over, but a tool still runs in the background -->
		<ToolGroup {workspace} {PatchView} {tools} cwd="/work" backgroundIds={[tools[0].id]} />
	</div>
</Story>

<Story
	name="Tool call that finishes while open"
	asChild
	play={async ({ canvas, canvasElement }) => {
		resetQueries();
		loadDetails.mockClear();
		const answer = (queries[2] = new DetailsQuery());
		const input = Array.from({ length: 18 }, (_, i) => `echo ${i}`).join('\n');
		watched = { ...leftOut[0], input, output: null, source: { input: 1 } };
		await userEvent.click(await canvas.findByText('Tool calls'));
		await userEvent.click(canvas.getByText('Check the changes').closest('summary')!);
		const shown = await canvas.findByText(/echo 17/);
		await expect(shown).toBeVisible();
		const height = canvasElement.offsetHeight;
		watched = leftOut[0];
		await waitFor(() => expect(canvasElement.querySelector('[data-live]')).toBeNull());
		// still asking: it stays as it was
		await waitFor(() => expect(loadDetails).toHaveBeenLastCalledWith({ input: 1, output: 2 }));
		await expect(answer.current).toBeUndefined();
		await expect(shown).toBeVisible();
		await expect(canvasElement.offsetHeight).toBe(height);
		await expect(canvas.queryByText('No output.')).toBeNull();
		answer.current = { input, output: 'M src/changes.ts' };
		await expect(await canvas.findByText('M src/changes.ts')).toBeVisible();
		await expect(canvas.getByText(/echo 17/)).toBeVisible();
	}}
>
	<div class="max-w-2xl sheet p-4">
		<ToolGroup tools={[watched]} load={loadDetails} live={watched.output === null} />
	</div>
</Story>

<!-- What a finished tool was given and said is asked for when it is opened. -->
<Story
	name="Tool calls read when opened"
	asChild
	play={async ({ canvas }) => {
		resetQueries();
		loadDetails.mockClear();
		await userEvent.click(canvas.getByText('Tool calls').closest('summary')!);
		await expect(loadDetails).not.toHaveBeenCalled();
		await userEvent.click(canvas.getByText('Check the changes').closest('summary')!);
		await expect(loadDetails).toHaveBeenCalledWith({ input: 1, output: 2 });
		await expect(canvas.getByText('git status --short && git diff --stat')).toBeVisible();
		await expect(canvas.getByText('M src/changes.ts')).toBeVisible();
		await userEvent.click(canvas.getByText('Wait for the answer').closest('summary')!);
		await expect(canvas.queryByText('No output.')).toBeNull();
		await userEvent.click(canvas.getByText('Read what is gone').closest('summary')!);
		const row = canvas.getByText('Read what is gone').closest('summary')!;
		await expect(await canvas.findByText('Could not load this.')).toBeVisible();
		// opening it anew asks nothing: the failure is kept
		await userEvent.click(row);
		await userEvent.click(row);
		await userEvent.click(await canvas.findByRole('button', { name: 'Retry' }));
		await waitFor(() => expect(canvas.getByRole('button', { name: 'Retry' })).toBeEnabled());
		await expect(canvas.getByText('Could not load this.')).toBeVisible();
		await userEvent.click(canvas.getByRole('button', { name: 'Retry' }));
		await expect(await canvas.findByText('Here after all')).toBeVisible();
		await expect(canvas.queryByText('Could not load this.')).toBeNull();
	}}
>
	<div class="max-w-2xl sheet p-4">
		<ToolGroup {workspace} {PatchView} tools={leftOut} load={loadDetails} cwd="/work" />
	</div>
</Story>

<!--
	As agents describe them: an icon for the kind, the title with its paths in mono. Open one
	to see the files it names (a changed file leads to its changes), its input and output.
-->
<Story
	name="Described tool calls"
	asChild
	play={async ({ canvas }) => {
		openSource.mockClear();
		openDiff.mockClear();
		const [group] = canvas.getAllByText('Tool calls');
		await userEvent.click(group.closest('summary')!);
		await userEvent.click(canvas.getAllByText('(40 - 59)')[0]);
		await userEvent.click(canvas.getAllByRole('button', { name: 'src/changes.ts:40' })[0]);
		await expect(openSource).toHaveBeenCalledWith('src/changes.ts', 40);
		await userEvent.click(canvas.getAllByText('src/git.ts')[0]);
		await userEvent.click(canvas.getAllByRole('button', { name: 'src/git.ts:12' })[0]);
		await expect(openDiff).toHaveBeenCalledWith('src/git.ts');
	}}
>
	<div class="max-w-2xl space-y-6">
		<ToolGroup {workspace} {PatchView} tools={described} cwd="/work" />
		<ToolGroup {workspace} {PatchView} tools={described} cwd="/work" live />
	</div>
</Story>

<!--
	Edits show what they changed, from the patch the agent sent: one file's diff after
	another, or in words what can't be drawn (a move, a picture, a patch too large to keep).
-->
<Story
	name="Edits"
	loaders={[loadDiffParser]}
	asChild
	play={async ({ canvas, canvasElement }) => {
		await userEvent.click(canvas.getByText('Tool calls').closest('summary')!);
		for (const call of canvasElement.querySelectorAll('details details > summary'))
			await userEvent.click(call);
		await expect(await canvas.findByText('Moved old.txt to new.txt')).toBeVisible();
		await expect(canvas.getByText('Added logo.png (not a text file)')).toBeVisible();
		await expect(canvas.getByText('This change is too large to show here.')).toBeVisible();
		await expect(canvas.getByText('src/greet.ts')).toBeVisible();
		// both patches drawn by the viewer
		await waitFor(() =>
			expect(canvasElement.querySelectorAll('.diff-view:not(:empty)')).toHaveLength(2)
		);
	}}
>
	<div class="max-w-2xl"><ToolGroup {workspace} {PatchView} tools={edits} cwd="/work" /></div>
</Story>

<Story
	name="Turn changes that failed to load"
	loaders={[loadDiffParser]}
	asChild
	play={async ({ canvas, canvasElement }) => {
		resetQueries();
		reviewing = true;
		await expect(await canvas.findByText('Could not load these changes.')).toBeVisible();
		await userEvent.click(canvas.getByRole('button', { name: 'Retry' }));
		await waitFor(() => expect(canvas.getByRole('button', { name: 'Retry' })).toBeEnabled());
		await userEvent.click(canvas.getByRole('button', { name: 'Retry' }));
		await waitFor(() => expect(canvasElement.querySelector('diffs-container')).toBeVisible());
		await expect(canvas.queryByText('Could not load these changes.')).toBeNull();
	}}
>
	{#if reviewing}
		<TurnWindow
			turn={{
				workspaceId: 'w',
				number: 1,
				diff: { files: [{ operation: 'modify', path: 'src/greet.ts' }], added: 1, removed: 1 },
				source: { diff: 8 }
			}}
			wrap={false}
			ontools={() => () => {}}
			{loadDetails}
		/>
	{/if}
</Story>

<Story
	name="Turn review files"
	loaders={[loadDiffParser]}
	asChild
	play={async ({ canvas, canvasElement }) => {
		function expectOverflow(overflow: 'scroll' | 'wrap') {
			const diffs = [...canvasElement.querySelectorAll('diffs-container')];
			expect(diffs).toHaveLength(3);
			for (const diff of diffs) {
				expect(diff.shadowRoot?.querySelector('pre')).toHaveAttribute('data-overflow', overflow);
			}
		}
		await waitFor(() => expectOverflow('scroll'));
		await userEvent.click(canvas.getByRole('button', { name: 'Wrap lines', pressed: false }));
		await waitFor(() => expectOverflow('wrap'));
		await userEvent.click(canvas.getByRole('button', { name: 'Wrap lines', pressed: true }));
		await waitFor(() => expectOverflow('scroll'));
		const [first, second] = canvasElement.querySelectorAll('details');
		await userEvent.click(first.querySelector('summary')!);
		await expect(first.open).toBe(false);
		await expect(second.open).toBe(true);
	}}
>
	<div class="flex justify-end p-2"><WindowTools tools={turnTools} {wrap} /></div>
	<div class="px-3">
		<PatchView
			collapsible
			cwd="/work"
			wrap={wrap.current}
			{ontools}
			load={async () => ({ old: null, new: `${'A long line of text. '.repeat(24)}\n` })}
			diff={{
				added: 5,
				removed: 1,
				files: [
					...edits[0].diff.files,
					...edits[1].diff.files,
					{
						operation: 'add',
						path: 'summary.txt',
						added: 1,
						blobs: { old: null, new: 'abc1234' }
					}
				],
				patch: edits[0].diff.patch! + edits[1].diff.patch!
			}}
		/>
	</div>
</Story>

<Story
	name="Expand turn context"
	loaders={[loadDiffParser]}
	asChild
	play={async ({ canvasElement }) => {
		const root = () => canvasElement.querySelector('diffs-container')?.shadowRoot;
		const expand = await waitFor(() => {
			const button = root()?.querySelector<HTMLElement>('[data-expand-button]');
			expect(button).toBeTruthy();
			return button!;
		});
		expect(root()?.querySelector('code')?.textContent).not.toContain('section12');
		await userEvent.click(expand);
		await waitFor(() => expect(root()?.querySelector('code')?.textContent).toContain('section12'));
	}}
>
	<PatchView
		collapsible
		load={async () => {
			const prefix = Array.from(
				{ length: 24 },
				(_, i) => `export const section${i + 1} = ${i + 1};\n`
			).join('');
			return {
				old: prefix + 'export const sections = 24;\n',
				new: prefix + 'export const sections = 25;\n'
			};
		}}
		diff={{
			files: [{ operation: 'modify', path: 'sections.ts' }],
			patch:
				'diff --git a/sections.ts b/sections.ts\nindex abc1234..def5678 100644\n--- a/sections.ts\n+++ b/sections.ts\n@@ -22,4 +22,4 @@\n' +
				Array.from({ length: 3 }, (_, i) => ` export const section${i + 22} = ${i + 22};\n`).join(
					''
				) +
				'-export const sections = 24;\n+export const sections = 25;\n'
		}}
	/>
</Story>

<!-- A picture the turn changed: both versions, as the file's own diff pane shows them. -->
<Story
	name="Turn picture"
	loaders={[loadDiffParser]}
	asChild
	play={async ({ canvas }) => {
		await expect(await canvas.findByText('Before')).toBeVisible();
		await expect(canvas.getByText('After')).toBeVisible();
		await expect(canvas.getAllByRole('img', { name: 'logo.svg' })).toHaveLength(2);
	}}
>
	<PatchView
		collapsible
		load={async () => ({ old: logo('#9ca3af'), new: logo('#d4a72c') })}
		diff={{
			added: 0,
			removed: 0,
			files: [
				{
					operation: 'modify',
					path: 'logo.svg',
					fileType: 'binary',
					blobs: { old: 'abc1234', new: 'def5678' }
				}
			]
		}}
	/>
</Story>

<Story
	name="Review finding"
	asChild
	play={async ({ canvas }) => {
		openSource.mockClear();
		await userEvent.click(canvas.getByRole('button', { name: 'src/changes.ts:40–42' }));
		await expect(openSource).toHaveBeenCalledWith('src/changes.ts', 40);
	}}
>
	<div class="max-w-2xl sheet p-4">
		<Markdown
			agentDirectives
			text={'I found one issue in the changes pane.\n\n::code-comment{title="Refresh the diff after a rename" body="The selection still points to the old path, so the diff stays empty until you select the file again." file="/work/src/changes.ts" start=40 end=42 priority=2}'}
		/>
	</div>
</Story>
