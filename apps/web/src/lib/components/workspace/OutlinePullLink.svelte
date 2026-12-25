<script lang="ts">
	import { keyOf, type Pull } from './team-work.ts';
	import { pullRow } from './outline-rows.ts';
	import OutlineLink from '@geordi/ui/OutlineLink.svelte';
	let { pull }: { pull: Pull } = $props();
</script>

<OutlineLink path={pullRow(keyOf(pull))} label={keyOf(pull) + ' ' + pull.title} />
