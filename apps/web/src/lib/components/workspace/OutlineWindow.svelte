<script lang="ts">
	import { resolve } from '$app/paths';
	import Loading from '@geordi/ui/Loading.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { follow } from '#lib/live.svelte.ts';
	import type { OutlineWorkspace } from '#lib/server/views.ts';
	import TurnOutline from './TurnOutline.svelte';
	import {
		acknowledgeTurn,
		answerQuestion,
		removeQueued,
		reply
	} from '../../../routes/workspaces.remote';

	/** The workspace's work as an outline of its turns, followed while the tab is shown. */
	let {
		workspaceId,
		onrun
	}: {
		workspaceId: string;
		/** Runs a command from an agent's message in a new terminal of this workspace. */
		onrun?: (command: string) => void;
	} = $props();

	const outline = follow<OutlineWorkspace>('outline', () => workspaceId);
</script>

<!-- the forge could not say how the work stands: what it shows may be behind, so it says so -->
{#if outline.error}
	<div class="mx-auto w-full max-w-3xl px-5 pt-4">
		<Notice>The outline stopped updating: {outline.error.message}</Notice>
	</div>
{/if}
{#if outline.current}
	<TurnOutline
		node={outline.current}
		pictures={(id) => resolve('/workspaces/[id]/picture', { id })}
		image={(id) => resolve('/images/[id]', { id })}
		{onrun}
		href={(id) => resolve('/workspaces/[id]', { id })}
		onsay={(workspaceId, text, images) => reply({ workspaceId, text, images })}
		onunqueue={(workspaceId, index, text, images) =>
			removeQueued({ workspaceId, index, text, images })}
		onacknowledge={(workspaceId, at) => acknowledgeTurn({ workspaceId, at })}
		onanswer={(workspaceId, question, answers) =>
			answerQuestion({ workspaceId, question, answers })}
	/>
{:else}
	<Loading label="Loading the outline…" />
{/if}
