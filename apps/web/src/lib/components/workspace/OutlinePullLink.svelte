<script lang="ts">
	import { keyOf, type Pull } from './team-work.ts';
	import OutlineLink from '@geordi/ui/OutlineLink.svelte';
	let { pull }: { pull: Pull } = $props();
</script>

<OutlineLink
	target={'pull:' + keyOf(pull)}
	reveal={['Pull Requests', 'pull:' + keyOf(pull)]}
	label={keyOf(pull) + ' ' + pull.title}
/>
