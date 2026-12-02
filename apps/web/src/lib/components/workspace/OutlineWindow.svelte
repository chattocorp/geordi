<script lang="ts">
	import { resolve } from '$app/paths';
	import Loading from '@geordi/ui/Loading.svelte';
	import { follow } from '#lib/live.svelte.ts';
	import type { OutlineWorkspace } from '#lib/server/views.ts';
	import TurnOutline from './TurnOutline.svelte';
	import {
		acknowledgeTurn,
		answerQuestion,
		removeQueued,
		say
	} from '../../../routes/workspaces.remote';

	/** The workspace's work as an outline of its turns, followed while the tab is shown. */
	let { workspaceId }: { workspaceId: string } = $props();

	const outline = follow<OutlineWorkspace>('outline', () => workspaceId);
</script>

{#if outline.current}
	<TurnOutline
		node={outline.current}
		pictures={(id) => resolve('/workspaces/[id]/picture', { id })}
		href={(id) => resolve('/workspaces/[id]', { id })}
		onsay={(workspaceId, text) => say({ workspaceId, text })}
		onunqueue={(workspaceId, index, text) => removeQueued({ workspaceId, index, text })}
		onacknowledge={(workspaceId, at) => acknowledgeTurn({ workspaceId, at })}
		onanswer={(workspaceId, question, answers) =>
			answerQuestion({ workspaceId, question, answers })}
	/>
{:else}
	<Loading label="Loading the outline…" />
{/if}
