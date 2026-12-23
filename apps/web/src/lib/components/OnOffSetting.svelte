<script lang="ts">
	import Segmented from '@geordi/ui/Segmented.svelte';

	let {
		title,
		description,
		on = $bindable()
	}: { title: string; description: string; on: boolean } = $props();
</script>

<!-- One thing in Settings that is on or off: what it is, and what it does. -->
<div class="flex items-center justify-between gap-4 pt-6">
	<div>
		<p class="text-sm font-medium">{title}</p>
		<p class="text-sm text-muted">{description}</p>
	</div>
	<Segmented
		label={title}
		bind:value={() => (on ? 'on' : 'off'), (value) => (on = value === 'on')}
		options={[
			{ value: 'on', label: 'On' },
			{ value: 'off', label: 'Off' }
		]}
	/>
</div>
