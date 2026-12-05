<script lang="ts">
	import { untrack } from 'svelte';
	import DiffView from '@geordi/ui/DiffView.svelte';
	import FileView from './FileView.svelte';
	import { describeChange, type PatchFile } from '#lib/patch.ts';
	import type { TurnText } from '@geordi/protocol';
	import type { OnTools } from './window-tools.svelte.ts';

	let {
		file,
		load,
		wrap,
		ontools
	}: {
		file: PatchFile;
		load: (path: string) => Promise<TurnText | null>;
		wrap: boolean;
		ontools?: OnTools;
	} = $props();
	let versions = $state.raw<TurnText | null>(null);
	// A file without a patch can still provide a text diff when its versions load.
	const wrappable = $derived(
		versions &&
			(versions.old === null || typeof versions.old === 'string') &&
			(versions.new === null || typeof versions.new === 'string') &&
			versions.old !== versions.new
	);
	$effect(() => {
		if (wrappable && ontools) return untrack(() => ontools({ wrappable: true }));
	});

	function observe(node: HTMLElement) {
		const path = file.path;
		const read = load;
		let stale = false;
		const observer = new IntersectionObserver(([entry]) => {
			if (!entry.isIntersecting) return;
			observer.disconnect();
			read(path).then(
				(result) => {
					if (!stale) versions = result;
				},
				() => {}
			);
		});
		observer.observe(node);
		return () => {
			stale = true;
			observer.disconnect();
		};
	}
</script>

<div {@attach observe}>
	{#if versions && (typeof versions.old === 'object' || typeof versions.new === 'object')}
		<!-- a picture or sound, before and after: as the file's own diff pane shows it -->
		<FileView path={file.path} old={versions.old} current={versions.new} {wrap} />
	{:else if versions}
		<DiffView
			path={file.path}
			old={typeof versions.old === 'string' ? versions.old : null}
			new={typeof versions.new === 'string' ? versions.new : null}
			{wrap}
		/>
	{:else if file.diff}
		<DiffView path={file.path} patch={file.diff} {wrap} />
	{:else}
		<p class="truncate code-dense text-muted">{describeChange(file)}</p>
	{/if}
</div>
