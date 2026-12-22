<script lang="ts">
	import type { AutoMode } from '#lib/auto-mode.ts';
	import { follow } from '#lib/live.svelte.ts';
	import { problemOf } from '#lib/problem.ts';
	import { tick, type ComponentProps } from 'svelte';
	import { writtenOf } from '@geordi/ui/keys';
	import { insertInComposer, type CheckPaths } from '@geordi/ui/pills';
	import AutoModeAction from './AutoModeAction.svelte';
	import { contextMenu, type MenuItem } from '#lib/ui/menu.svelte.ts';
	import ComposerButton from '@geordi/ui/ComposerButton.svelte';
	import { INVITEE, nextName, type Invitation } from '#lib/team-invite.ts';
	import type { Harness, Preset } from '@geordi/protocol';
	import HarnessPicker, { resolveChoice, type HarnessChoice } from './HarnessPicker.svelte';
	import WithMessageImages from '../WithMessageImages.svelte';
	import ReplyComposer from '@geordi/ui/ReplyComposer.svelte';
	import type { SessionControls } from './SessionControls.svelte';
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
		controls,
		harnesses = [],
		presets = [],
		auto,
		controlAuto,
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
		controls?: SessionControls;
		harnesses?: Harness[];
		presets?: Preset[];
		auto?: AutoMode;
		controlAuto?: (input: { id: string; action: 'start' | 'pause' }) => Promise<unknown>;
		leadSuggestion?: string | null;
		files?: ComponentProps<typeof ReplyComposer>['files'];
		paths?: CheckPaths;
		send: Send;
		stop?: (id: string) => Promise<unknown>;
		showComment: (comment: Feedback) => void;
		posted: () => void;
	} = $props();
	const { data, context, people, pending, problem, hasMessage, empty, recipients, mentions } =
		$derived(draft);
	const comments = $derived(draft.comments);
	const item = $derived(context.item);
	const { nameOf, sessions, live } = $derived(roster);
	// The member summary can refer to another checkout. Only the original
	// session supplies a suggestion or a stop action in the main conversation.
	const lead = $derived(sessions.get(id));
	const active = $derived(auto?.status === 'active');
	const writing = $derived(!empty || !!data.text || pending);
	let autoProblem = $state('');
	async function changeAuto(action: 'start' | 'pause') {
		try {
			await controlAuto?.({ id, action });
			autoProblem = '';
		} catch (error) {
			autoProblem = problemOf(error, 'Could not update Auto Mode.');
		}
	}
	follow('autoDraft', () => (active && writing ? id : undefined));
	const invite = $derived(mentions.includes(INVITEE) ? data.invite : undefined);
	function choiceOf(invite: Invitation): HarnessChoice {
		const { agent, preset, model, effort, permissionMode } = invite;
		return {
			agent,
			preset,
			settings: {
				[agent]: {
					model,
					effort,
					permissionMode,
					named:
						!!model && !harnesses.find((h) => h.agent === agent)?.models.some((m) => m.id === model)
				}
			}
		};
	}
	function configure(name: string, choice: HarnessChoice) {
		const { harness, model, effort, preset, permissionMode } = resolveChoice(
			harnesses,
			choice,
			undefined,
			presets
		);
		data.invite = {
			name,
			agent: harness.agent,
			model: model?.id,
			effort,
			preset: preset?.name,
			permissionMode
		};
	}
	function add(preset?: Preset) {
		const name = nextName([...roster.members.values()].map((m) => m.name));
		const agent =
			preset?.agent ?? harnesses.find((h) => h.agent === lead?.agent)?.agent ?? harnesses[0].agent;
		configure(name, { agent, preset: preset?.name, settings: {} });
		return { recipientId: INVITEE, text: '@' + name };
	}
	const invitations = $derived(
		!invite && harnesses.length
			? [
					...presets
						.filter((p) => harnesses.some((h) => h.agent === p.agent))
						.map((p) => ({
							text: 'Add ' + p.label,
							description: p.description,
							recipientId: 'preset:' + p.name,
							invite: () => add(p)
						})),
					{ text: 'Add agent…', invite: () => add() }
				]
			: []
	);
	const toLead = $derived(recipients.length === 1 && recipients[0] === id);
	function original(item: Feedback['item']) {
		return ('number' in item ? (item.worktreeId ?? id) : item.id) === id;
	}
	const toSession = $derived(
		toLead &&
			(!item || original(item)) &&
			comments.every((c) => c.recipientId === id && original(c.item))
	);
	const running = $derived(!!stop && toSession && lead?.status === 'running');
	const queueOnly = $derived(running && lead?.agent === 'opencode');
	const session = $derived(toSession ? controls : undefined);
	const suggestion = $derived(
		toSession && !comments.length && lead?.status === 'idle' ? leadSuggestion : null
	);
	const options = $derived(
		people.map(({ recipientId, text }) => ({ value: recipientId, label: text }))
	);
	let input: HTMLElement;
	export function ping(key?: string) {
		const form = input.querySelector('form');
		if (!form || pending) return;
		if (!key) return insertInComposer(form, '@');
		const person =
			key === INVITEE && invitations.length ? add() : people.find((p) => p.recipientId === key);
		if (person && !mentions.includes(key))
			insertInComposer(form, person.text + ' ', [
				{ kind: 'recipient', recipientId: key, from: 0, to: person.text.length }
			]);
	}
	export function focus() {
		input?.querySelector<HTMLElement>('.cm-content')?.focus();
	}
	const autoKeys = ['alt', 'enter'];
	const canSendAuto = $derived(!!controlAuto && toSession && !active && !empty && !pending);
	const autoLabel = $derived(queueOnly ? 'Queue with Auto Mode' : 'Send with Auto Mode');
	let option = $state(false);
	function modifiers(event: KeyboardEvent) {
		option = event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
	}
	function sendAuto() {
		if (canSendAuto) input.querySelector<HTMLButtonElement>('button[value=auto]')?.click();
	}
	function sendOptions(): MenuItem[] {
		if (pending || empty) return [];
		if (active)
			return [
				{
					label: 'Pause Auto Mode',
					icon: 'icon-[heroicons--pause-solid]',
					onselect: () => changeAuto('pause')
				}
			];
		return [
			{
				label: autoLabel,
				keys: autoKeys,
				icon: 'icon-[heroicons--play-solid]',
				onselect: sendAuto
			}
		];
	}

	async function submit(mode: string | null | undefined) {
		const start = mode === 'auto' && toSession && !active;
		const target = id;
		const sent = await draft.submit(send, posted, mode === 'queue' || (start && queueOnly));
		if (sent && start && id === target) await changeAuto('start');
		await tick();
		focus();
	}
</script>

<svelte:window onkeydown={modifiers} onkeyup={modifiers} onblur={() => (option = false)} />

<div bind:this={input}>
	<WithMessageImages
		disabled={pending}
		allowEmpty={comments.length > 0}
		form={{
			onsubmit(event) {
				event.preventDefault();
				void submit(event.submitter?.getAttribute('value'));
			}
		}}
		imageField={{ name: 'images' }}
		bind:images={data.images}
	>
		{#snippet children(imageProps, hasImages)}
			<ReplyComposer
				{...imageProps}
				{...session}
				focused
				{live}
				suggestion={hasImages ? null : suggestion}
				problems={[
					...(autoProblem ? [autoProblem] : []),
					...(session?.problem ? [session.problem] : []),
					...(problem ? [problem] : [])
				]}
				{running}
				canSteer={lead?.agent !== 'opencode'}
				stopLabel={'Stop ' + lead?.name}
				onstop={() => stop?.(id)}
				onaltenter={canSendAuto ? sendAuto : undefined}
				sendButton={{
					type: 'submit',
					value: 'steer',
					disabled: empty || pending,
					...(controlAuto &&
						(active || toSession) && {
							title:
								(running ? 'Steer' : 'Send') +
								(active
									? ' · Right-click to pause Auto Mode'
									: ` · ${writtenOf(autoKeys)} to send with Auto Mode`)
						})
				}}
				queueButton={{ type: 'submit', value: 'queue', disabled: empty || pending }}
				bind:value={data.text}
				bind:pills={data.pills}
				{files}
				{paths}
				{invitations}
				recipients={draft.legacy ? [] : people}
				placeholder="Message"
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
											title={[recipient, comment.ref, location, comment.quote, comment.body].join(
												'\n'
											)}
											disabled={!!comment.pull && !('number' in comment.item)}
											onclick={() => showComment(comment)}
										>
											<span class="icon-[lucide--message-square-text] size-4 shrink-0 text-muted"
											></span>
											{#if comment.pull && !('number' in comment.item)}<span class="text-muted">
													#{comment.pull}
												</span>
											{:else if 'number' in comment.item}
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
										{#if !draft.legacy}<Select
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
											</Select>{/if}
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
				{#snippet primary(action)}
					{#if controlAuto && (active || toSession)}
						{#if !writing && active && auto}
							<AutoModeAction {auto} pause={() => changeAuto('pause')} />
						{:else if !writing && toSession}
							<ComposerButton
								icon="icon-[heroicons--play-solid]"
								label="Enable Auto Mode"
								class="text-muted hover:text-ink"
								title={auto?.reason ? auto.reason + ' · Enable Auto Mode' : 'Enable Auto Mode'}
								onclick={() => changeAuto('start')}
							/>
						{:else}
							<span class="inline-flex" {@attach contextMenu(sendOptions)}>
								{#if option && canSendAuto}
									<ComposerButton
										variant="primary"
										icon="icon-[heroicons--play-solid]"
										label={autoLabel}
										title={autoLabel + ' · ' + writtenOf(autoKeys)}
										onclick={sendAuto}
									/>
								{:else}
									{@render action()}
								{/if}
							</span>
						{/if}
						{#if canSendAuto}
							<button hidden type="submit" value="auto" disabled={pending}>
								Send with Auto Mode
							</button>
						{/if}
					{:else}
						{@render action()}
					{/if}
				{/snippet}
				{#snippet recipient()}
					{#if invite && harnesses.length}
						<span class="pl-2 label">New agent</span>
						<HarnessPicker
							{harnesses}
							{presets}
							choice={choiceOf(invite)}
							onchange={(choice) => configure(invite.name, choice)}
						/>
					{/if}
					<div class="flex min-w-0 items-center gap-1">
						{#if !draft.legacy && !mentions.length && (!comments.length || hasMessage)}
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
				{/snippet}
			</ReplyComposer>
		{/snippet}
	</WithMessageImages>
</div>
