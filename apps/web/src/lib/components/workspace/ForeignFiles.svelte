<script lang="ts">
	import type { Snippet } from 'svelte';
	import { setChangedFiles } from '#lib/changedFiles.ts';

	/**
	 * What is shown of another workspace inside a page: the page's changed files (and the
	 * links to them in what agents wrote) are not that one's, so under here there are none.
	 */
	let { children }: { children: Snippet } = $props();
	setChangedFiles(undefined);
</script>

{@render children()}
