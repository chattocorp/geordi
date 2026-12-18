<script lang="ts">
	import { tick, type ComponentProps } from 'svelte';
	import { insertInComposer, type CheckPaths } from '@geordi/ui/pills';
	import ComposerButton from '@geordi/ui/ComposerButton.svelte';
	import MessageComposer from '../MessageComposer.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import Select from '#lib/ui/Select.svelte';
	import { whereIs } from '#lib/review.ts';
	import { pullLabel, scopeTitle, type TeamRoster } from './team-work.ts';
	import { referenceLabel, type TeamDraft, type Send } from './team-draft.svelte.ts';
	import type { Feedback } from './team-feedback.ts';
	let {
		draft,
		roster,
		id,
		leadSuggestion,
		files,
		paths,
		send,
		stop,
		showComment,
		posted
	}: {
		draft: TeamDraft;
		roster: TeamRoster;
		id: string;
		leadSuggestion?: string | null;
		files?: ComponentProps<typeof MessageComposer>['files'];
		paths?: CheckPaths;
		send: Send;
		stop?: (id: string) => Promise<unknown>;
		showComment: (comment: Feedback) => void;
		posted: () => void;
	} = $props();
	const { data, context, people, pending, problem, hasMessage, empty, recipients, mentions } =
		$derived(draft);
	const { comments } = $derived(data);
	const item = $derived(context.item);
	const { nameOf, sessions, live } = $derived(roster);
	// The member summary can refer to another checkout. Only the original
	// session supplies a suggestion or a stop action in the main conversation.
	const lead = $derived(sessions.get(id));
	const toLead = $derived(!comments.length && recipients.length === 1 && recipients[0] === id);
	const suggestion = $derived(toLead && lead?.status === 'idle' ? leadSuggestion : null);
	const options = $derived(
		people.map(({ recipientId, text }) => ({ value: recipientId, label: text }))
	);
	let input: HTMLElement;
	export function ping(key?: string) {
		const form = input.querySelector('form');
		if (!form || pending) return;
		if (!key) return insertInComposer(form, '@');
		const person = people.find((p) => p.recipientId === key);
		if (person && !mentions.includes(key))
			insertInComposer(form, person.text + ' ', [
				{ kind: 'recipient', recipientId: key, from: 0, to: person.text.length }
			]);
	}
	export function focus() {
		input?.querySelector<HTMLElement>('.cm-content')?.focus();
	}
	async function submit() {
		await draft.submit(send, posted);
		await tick();
		focus();
	}
</script>

<div bind:this={input}>
	<MessageComposer
		focused
		{live}
		{suggestion}
		problems={problem ? [problem] : []}
		allowEmpty={comments.length > 0}
		form={{
			onsubmit(event) {
				event.preventDefault();
				void submit();
			}
		}}
		imageField={{ name: 'images' }}
		bind:value={data.text}
		bind:pills={data.pills}
		bind:images={data.images}
		{files}
		{paths}
		recipients={people}
		placeholder="Message"
		rows={2}
		disabled={pending}
	>
		{#snippet recipientIcon(name: string)}<TeamAvatar {name} />{/snippet}
		{#snippet header()}
			<div class="px-3">
				{#if comments.length}
					<div class="scroller flex max-h-32 flex-wrap gap-1">
						{#each comments as comment (comment.id)}
							{@const location = comment.path + ', ' + whereIs(comment.range)}
							{@const recipient = '@' + nameOf(comment.recipientId)}
							<span
								class="inline-flex max-w-full min-w-0 items-center rounded-full bg-bubble text-xs"
							>
								<button
									type="button"
									class="flex min-w-0 items-center gap-1.5 rounded-full py-1 pr-1 pl-2 hover:bg-hover"
									aria-label={'Show comment on ' + location + ' for ' + recipient}
									title={[recipient, comment.ref, location, comment.quote, comment.body].join('\n')}
									onclick={() => showComment(comment)}
								>
									<span class="icon-[lucide--message-square-text] size-4 shrink-0 text-muted"
									></span>
									{#if 'number' in comment.item}
										<span class="shrink-0 text-muted">
											{pullLabel(comment.item.number, comment.item.repoId)}
										</span>
									{/if}
									<span class="truncate code-dense">
										{comment.path.split('/').pop()}:{comment.range.start}{comment.range.end !==
										comment.range.start
											? '–' + comment.range.end
											: ''}
									</span>
									{#if comment.earlier}<span class="shrink-0 text-warning">
											Earlier version
										</span>{/if}
								</button>
								<Select
									label={'Recipient for ' + comment.ref + ', ' + location}
									title="Change comment recipient"
									{options}
									bind:value={comment.recipientId}
								>
									{#snippet trigger()}
										<span class="truncate font-medium text-accent-ink">
											{recipient}
										</span>
									{/snippet}
								</Select>
								<ComposerButton
									variant="ghost"
									icon="icon-[lucide--x]"
									label={'Remove comment on ' + location}
									title="Remove comment"
									onclick={() => draft.discussion.remove(comment.id)}
								/>
							</span>
						{/each}
					</div>
				{/if}
				{#if item}
					<button
						type="button"
						class="quiet-action max-w-full text-xs"
						title="Remove from message"
						disabled={pending}
						onclick={draft.detach}
					>
						<span
							class={[
								'size-4 shrink-0',
								'id' in item ? 'icon-[lucide--git-branch]' : 'icon-[lucide--git-pull-request]'
							]}
						></span>
						<span class="truncate" title={referenceLabel(context)}>
							{'id' in item
								? item.name + ' · ' + (scopeTitle(context.scope) ?? 'Local')
								: pullLabel(item.number, item.repoId)}
						</span>
						<span class="icon-[lucide--x] size-3.5 shrink-0"></span>
					</button>
				{/if}
			</div>
		{/snippet}
		{#snippet footer()}
			<div class="flex min-w-0 flex-1 items-center gap-1">
				{#if !mentions.length && (!comments.length || hasMessage)}
					<span class="shrink-0 pl-2 text-xs text-muted">
						{comments.length ? 'Message to' : 'To'}
					</span>
					<ComposerButton
						variant="ghost"
						class="max-w-full min-w-0"
						title="Choose a recipient"
						disabled={pending}
						onclick={() => ping()}
					>
						<span class="truncate">
							{recipients.map((key) => '@' + nameOf(key)).join(', ')}
						</span>
						<span class="icon-[lucide--chevron-down] size-3.5 shrink-0"></span>
					</ComposerButton>
				{/if}
			</div>
			{#if stop && toLead && !item && lead?.status === 'running'}
				<ComposerButton
					icon="icon-[lucide--square]"
					label={'Stop ' + lead.name}
					onclick={() => stop?.(id)}
				/>
			{/if}
			<ComposerButton
				type="submit"
				variant="primary"
				icon="icon-[lucide--arrow-up]"
				label="Send"
				disabled={empty || pending}
			/>
		{/snippet}
	</MessageComposer>
</div>
