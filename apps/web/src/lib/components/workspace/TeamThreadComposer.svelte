<script module lang="ts">
	import type { FileMatch } from '@geordi/protocol';
	import type { Pill, CheckPaths } from '@geordi/ui/pills';

	export type ThreadActions = {
		send(message: {
			workspaceId: string;
			input: number;
			text: string;
			pills: Pill[];
			images: string[];
			queue: boolean;
		}): Promise<unknown>;
		stop(id: string): Promise<unknown>;
		remove(message: {
			workspaceId: string;
			index: number;
			text: string;
			images: string[];
		}): Promise<unknown>;
		files(args: { workspaceId: string; query: string }): PromiseLike<FileMatch[]>;
		paths(args: { workspaceId: string; paths: string[] }): ReturnType<CheckPaths>;
	};
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import ReplyComposer from '@geordi/ui/ReplyComposer.svelte';
	import { draft } from '#lib/drafts.svelte.ts';
	import WithMessageImages from '../WithMessageImages.svelte';
	import type { TeamThread } from '#lib/server/team-threads.ts';
	import type { Member } from './team-work.ts';
	import TeamAvatar from '@geordi/ui/TeamAvatar.svelte';

	let {
		thread,
		session,
		actions,
		posted
	}: {
		thread: TeamThread;
		session: Member;
		actions: Omit<ThreadActions, 'remove'>;
		posted: () => void;
	} = $props();

	let text = $state('');
	const written = draft(
		() => `thread:${thread.session}:${thread.input}`,
		() => ({ value: () => text, set: (value) => (text = value) })
	);
	let pending = $state(false);
	let problem = $state('');
	async function submit(form: HTMLFormElement, queue: boolean) {
		if (pending) return;
		pending = true;
		problem = '';
		try {
			await actions.send({
				workspaceId: thread.session,
				input: thread.input,
				text,
				images: written.images,
				pills: written.pills,
				queue
			});
			written.clear();
			if (!form.isConnected) return;
			form.reset();
			posted();
		} catch {
			problem = 'Could not send this reply. Try again.';
		} finally {
			pending = false;
			await tick();
			if (form.isConnected) form.querySelector<HTMLElement>('.cm-content')?.focus();
		}
	}
</script>

<div class="flex min-h-0 flex-col px-4 pt-2 pb-4">
	<WithMessageImages
		form={{
			onsubmit(event) {
				event.preventDefault();
				void submit(event.currentTarget, event.submitter?.getAttribute('value') === 'queue');
			}
		}}
		imageField={{ name: 'images' }}
		bind:images={written.images}
		disabled={pending}
	>
		{#snippet children(imageProps)}
			<ReplyComposer
				{...imageProps}
				bind:value={text}
				bind:pills={written.pills}
				files={(query) => actions.files({ workspaceId: thread.session, query })}
				paths={(paths) => actions.paths({ workspaceId: thread.session, paths })}
				disabled={pending}
				running={session.status === 'running'}
				canSteer={session.agent !== 'opencode'}
				problems={problem ? [problem] : []}
				onstop={() => actions.stop(thread.session)}
			>
				{#snippet options()}
					<span class="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted">
						<TeamAvatar name={session.name} compact />
						<span class="truncate">{session.name}</span>
					</span>
				{/snippet}
			</ReplyComposer>
		{/snippet}
	</WithMessageImages>
</div>
