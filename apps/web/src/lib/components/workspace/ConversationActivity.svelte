<script lang="ts">
	import Button from '@geordi/ui/Button.svelte';
	import { getConversationActivity } from './window-tools.svelte.ts';

	const activity = getConversationActivity();
</script>

<Button
	variant="ghost"
	size="sm"
	icon="icon-[lucide--list-tree]"
	label="Show tool calls and progress"
	aria-pressed={activity.current}
	onclick={() => (activity.current = !activity.current)}
/>
