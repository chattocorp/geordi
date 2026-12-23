<script lang="ts" module>
	export type DiffSide = 'deletions' | 'additions';
	/** Something shown under a line of the diff: what, by `key`, is the `annotation` snippet's. */
	export type DiffAnnotation = { key: string; side: DiffSide; line: number };
</script>

<script lang="ts">
	import type { FileDiffMetadata, SelectedLineRange } from '@pierre/diffs';
	import type { Snippet } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import { SvelteMap } from 'svelte/reactivity';
	import { untrack } from 'svelte';

	type Props = {
		/** The file's path; its extension picks the syntax highlighting. */
		path: string;
		/** The file before and after, `null` where it doesn't exist. */
		old?: string | null;
		new?: string | null;
		/**
		 * Instead of both versions, a file's part of a parsed patch: its changes
		 * with a few lines around them, which is all there is to see.
		 */
		patch?: FileDiffMetadata;
		/** Whether the diff is on screen yet: the viewer is loaded on first use, which takes a moment. */
		ready?: boolean;
		/** Whether long lines wrap, rather than scroll sideways. */
		wrap?: boolean;
		/** What is shown under lines of the diff, each drawn by `annotation`. */
		annotations?: DiffAnnotation[];
		annotation?: Snippet<[key: string, diff: FileDiffMetadata]>;
		/**
		 * Lines can be picked, with the button beside a line or by their numbers: called with
		 * the lines picked.
		 */
		onselect?: (range: SelectedLineRange, diff: FileDiffMetadata) => void;
		/** The lines shown as picked: those being written about, say. */
		selected?: SelectedLineRange | null;
	};
	let {
		path,
		old = null,
		new: current = null,
		patch,
		ready = $bindable(false),
		wrap = false,
		annotations = [],
		annotation,
		onselect,
		selected = null
	}: Props = $props();

	/** The viewer on screen, so that wrapping can change without rendering the diff afresh. */
	let view = $state.raw<import('@pierre/diffs').FileDiff<string>>();
	$effect(() => {
		const overflow = wrap ? 'wrap' : 'scroll';
		if (!view || view.options.overflow === overflow) return;
		view.setOptions({ ...view.options, overflow });
		view.rerender();
	});

	/** Where each annotation is shown: an element the viewer placed under its line. */
	const slots = new SvelteMap<string, HTMLElement>();
	const toViewer = (list: DiffAnnotation[]) =>
		list.map(({ key, side, line }) => ({ side, lineNumber: line, metadata: key }));
	/** The diff on screen, as the viewer parsed it. */
	let shown = $state.raw<FileDiffMetadata>();
	/** The annotations the viewer has, as text: given again unchanged, they are left alone. */
	let given = '[]';
	$effect(() => {
		const list = toViewer(annotations);
		const text = JSON.stringify(list);
		if (!view || text === given) return;
		given = text;
		view.setLineAnnotations(list);
		view.rerender();
	});

	$effect(() => {
		if (onselect) view?.setSelectedLines(selected);
	});

	/** Shows what an annotation holds in its place in the viewer, which is outside this component. */
	const into =
		(key: string): Attachment<HTMLElement> =>
		(node) => {
			const slot = slots.get(key);
			if (!slot) return;
			slot.append(node);
			return () => node.remove();
		};

	// A PR patch can gain its surrounding lines after the reader has started
	// reviewing it. Update the mounted viewer without tearing down its container.
	const hasPatch = $derived(!!patch);
	$effect(() => {
		if (!view || !patch || patch === shown) return;
		view.render({ fileDiff: patch });
		shown = patch;
	});

	// The diff is rendered afresh (losing any expanded context) when these change, so they
	// must only change when the text really does, not whenever the data is fetched again.
	const name = $derived(path);
	const before = $derived(old);
	const after = $derived(current);

	const isDark = () => document.documentElement.classList.contains('dark');

	/**
	 * Renders the diff with Pierre's diff viewer (https://diffs.com). It gets both whole
	 * files, so the unchanged lines between changes start collapsed and can be expanded a
	 * few at a time, without ever leaving the diff.
	 */
	const diff: Attachment<HTMLElement> = (node) => {
		// Read here so that a change to the file renders the diff afresh.
		const [was, is] = [before, after];
		if (!hasPatch && was === null && is === null) return;

		ready = false;
		let dispose = () => {};
		let disposed = false;

		// The viewer needs a browser (it renders into a shadow root), so it is loaded here.
		import('@pierre/diffs').then(({ FileDiff, parseDiffFromFile }) => {
			if (disposed) return;

			const select = (range: SelectedLineRange | null) => {
				if (range && shown) onselect?.(range, shown);
			};
			const viewer = new FileDiff<string>({
				// the same themes as code in agent output (see markdown.ts)
				theme: { light: 'github-light', dark: 'github-dark-dimmed' },
				themeType: isDark() ? 'dark' : 'light',
				// Shiki's JavaScript engine can backtrack indefinitely on Go struct comments.
				preferredHighlighter: 'shiki-wasm',
				diffStyle: 'unified',
				overflow: wrap ? 'wrap' : 'scroll',
				// the window's tab already names the file
				disableFileHeader: true,
				expansionLineCount: 20,
				// our tokens instead of the themes' own backgrounds
				unsafeCSS: `:host { --diffs-bg: var(--bg) !important; }`,
				...(onselect && {
					enableGutterUtility: true,
					enableLineSelection: true,
					onGutterUtilityClick: select,
					onLineSelectionEnd: select
				}),
				renderAnnotation: ({ metadata: key }) => {
					const slot = document.createElement('div');
					slots.set(key, slot);
					return slot;
				}
			});
			const fileDiff =
				patch ??
				parseDiffFromFile(
					was === null ? null : { name, contents: was },
					is === null ? null : { name, contents: is }
				);
			viewer.render({
				fileDiff,
				containerWrapper: node,
				lineAnnotations: untrack(() => toViewer(annotations))
			});
			given = JSON.stringify(untrack(() => toViewer(annotations)));
			shown = fileDiff;
			view = viewer;
			ready = true;

			const themed = new MutationObserver(() => viewer.setThemeType(isDark() ? 'dark' : 'light'));
			themed.observe(document.documentElement, { attributeFilter: ['class'] });

			dispose = () => {
				themed.disconnect();
				if (view === viewer) view = undefined;
				slots.clear();
				viewer.cleanUp();
			};
		});

		return () => {
			disposed = true;
			dispose();
		};
	};
</script>

<div class="diff-view" {@attach diff}></div>

{#if annotation && shown}
	<!-- (each is moved into its place in the viewer) -->
	<div hidden>
		{#each annotations as { key } (key)}
			{#if slots.has(key)}
				<div {@attach into(key)}>{@render annotation(key, shown)}</div>
			{/if}
		{/each}
	</div>
{/if}

<style>
	/* The viewer lives in a shadow root; these custom properties are its styling API. */
	.diff-view {
		--diffs-font-family: var(--font-mono);
		--diffs-font-features: 'liga' 0, 'calt' 0;
		--diffs-font-size: var(--text-xs);
		--diffs-line-height: 1.55;
		--diffs-addition-color-override: var(--ok);
		--diffs-deletion-color-override: var(--danger);
		/* what is picked, and the button that picks it: the accent, like everything chosen */
		--diffs-modified-color-override: var(--accent);
	}
</style>
