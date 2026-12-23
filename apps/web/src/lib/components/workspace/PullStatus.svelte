<script lang="ts">
	import StatusIcon from '@geordi/ui/StatusIcon.svelte';
	import type { Pull } from './team-work.ts';
	let { item, label }: { item: Pull; label: string } = $props();
</script>

<StatusIcon
	{label}
	tone={item.state === 'merged'
		? 'merged'
		: item.state === 'closed'
			? 'danger'
			: item.draft
				? 'neutral'
				: 'ok'}
>
	<span
		class={[
			'size-4',
			item.state === 'merged'
				? 'icon-[lucide--git-merge]'
				: item.state === 'closed'
					? 'icon-[lucide--git-pull-request-closed]'
					: item.draft
						? 'icon-[lucide--git-pull-request-draft]'
						: 'icon-[lucide--git-pull-request]'
		]}
	></span>
</StatusIcon>
