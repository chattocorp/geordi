<script lang="ts">
	import FileView from './FileView.svelte';
	import ConversationPreview from '@geordi/ui/ConversationPreview.svelte';
	import type { ConversationSnapshot } from '@geordi/ui/pills';
	import type { OnTools } from './window-tools.svelte.ts';
	let { snapshot, ontools }: { snapshot: ConversationSnapshot; ontools: OnTools } = $props();
</script>

<FileView path="conversation.md" current={snapshot.text} {ontools}>
	{#snippet rendered()}
		<div class="mx-auto flex max-w-3xl flex-col gap-6 wrap-anywhere">
			<ConversationPreview text={snapshot.text} count={snapshot.count} />
		</div>
	{/snippet}
</FileView>
