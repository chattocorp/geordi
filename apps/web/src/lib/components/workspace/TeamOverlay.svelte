<script lang="ts">
	import { resolve } from '$app/paths';
	import { onMount, type Snippet } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { fly } from 'svelte/transition';
	import PaneTabs from '@geordi/ui/PaneTabs.svelte';
	import Button from '@geordi/ui/Button.svelte';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import Select from '#lib/ui/Select.svelte';
	import type { TeamThread } from '#lib/server/team-threads.ts';
	import { setWorkLinks, type WorkLinks } from '#lib/workspace-links.ts';
	import TokenUsage from '../TokenUsage.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import type { ThreadTarget } from './TeamThread.svelte';
	import {
		activityQuery,
		isWorking,
		sessionId,
		type Member,
		type TeamRoster
	} from './team-work.ts';

	import type { ConversationCopy } from './conversation-copy.svelte.ts';
	let {
		copy,
		links,
		roster,
		session,
		thread,
		openAgent,
		leadId,
		expanded = false,
		toggle,
		children,
		onclose
	}: {
		copy: ConversationCopy;
		links?: WorkLinks;
		roster: TeamRoster;
		session: Member;
		thread?: TeamThread;
		leadId?: string;
		expanded?: boolean;
		toggle?: () => void;
		openAgent?: (id: string, target?: ThreadTarget) => void;
		children: Snippet;
		onclose: () => void;
	} = $props();

	setWorkLinks(() => ({ links, repoId: session.repoId }));
	const kind = $derived(thread ? 'thread' : 'conversation');
	const contexts = $derived(roster.members.get(session.id)?.sessions);
	const prefix = $props.id();
	let pane: HTMLDialogElement;
	onMount(() => pane.focus({ preventScroll: true }));
</script>

<svelte:window
	onkeydown={(event) => {
		if (
			event.key === 'Escape' &&
			!event.defaultPrevented &&
			(document.activeElement === document.body ||
				document.activeElement?.closest('dialog') === pane)
		) {
			event.preventDefault();
			onclose();
		}
	}}
/>

<!-- Only the conversation is covered. Work stays usable beside it. -->
<div class="@container absolute inset-0 z-10 overflow-hidden rounded-card">
	<button
		class="absolute inset-0 bg-frame/60"
		tabindex="-1"
		aria-label="Dismiss {kind}"
		onclick={onclose}
	></button>
	<dialog
		data-checkout={session.worktreeId}
		bind:this={pane}
		open
		aria-label="{session.name} {kind}"
		tabindex="-1"
		class={[
			'absolute inset-y-0 right-0 left-auto m-0 flex h-full w-full flex-col sheet p-0 text-ink outline-none',
			expanded ? 'max-w-none' : 'max-w-2xl shadow-card-float @xl:w-4/5'
		]}
		in:fly={{ x: 40, duration: prefersReducedMotion.current ? 0 : 160 }}
	>
		<PaneTabs {prefix} tabs={[kind]} current={kind}>
			{#snippet tab()}
				<span class="contents" {@attach copy.menu}>
					{#if copy.feedback}<span class="text-xs" role="status">{copy.feedback}</span>{/if}
					{#if thread}
						<span class="icon-[lucide--messages-square] size-4 shrink-0"></span>Thread
					{:else}
						<TeamAvatar name={session.name} working={isWorking(session)} />
						<span class="truncate">{session.name}</span>
					{/if}
				</span>
			{/snippet}

			{#snippet actions()}
				{#if thread}
					{#if openAgent}
						<Button
							size="sm"
							variant="ghost"
							icon="icon-[lucide--arrow-up-right]"
							onclick={() => openAgent?.(thread.session, { input: thread.input })}
						>
							Open conversation
						</Button>
					{/if}
				{:else}
					{#if session.tokenUsage}
						<TokenUsage usage={session.tokenUsage} label="Conversation tokens" />
					{/if}
					{#if contexts}
						<div class="flex max-w-24 min-w-0 md:max-w-52">
							<Select
								label="Agent worktree"
								options={contexts.map((s) => ({
									value: sessionId(s),
									label: roster.sessionLabel(s)
								}))}
								bind:value={() => sessionId(session), (key) => key && openAgent?.(key)}
							>
								{#snippet trigger()}
									<span class="truncate text-ink md:hidden">
										{roster.sessionLabel(session, true)}
									</span>
									<span class="hidden truncate text-ink md:inline">
										{roster.sessionLabel(session)}
									</span>
								{/snippet}
								{#snippet icon(option)}
									{@const candidate = roster.sessions.get(option.value)}
									{#if candidate && isWorking(candidate)}
										<Spinner label="Working" />
									{:else}
										<span class="icon-[lucide--git-branch] size-4 shrink-0 text-muted"></span>
									{/if}
								{/snippet}
							</Select>
						</div>
					{:else}
						<span
							class={[
								'hidden max-w-48 truncate px-2 text-xs text-muted md:block',
								session.branch && 'font-mono'
							]}
							title={session.branch ?? session.model}
						>
							{session.branch ?? session.model}
						</span>
					{/if}
					<Button
						variant="ghost"
						size="sm"
						icon={expanded ? 'icon-[lucide--shrink]' : 'icon-[lucide--expand]'}
						label={expanded ? 'Collapse conversation' : 'Expand conversation'}
						onclick={(event) => {
							if (
								!toggle ||
								event.button ||
								event.metaKey ||
								event.ctrlKey ||
								event.shiftKey ||
								event.altKey
							)
								return;
							event.preventDefault();
							toggle();
						}}
						href={resolve(`/workspaces/[id]${activityQuery(session)}`, {
							id: leadId ?? session.worktreeId
						})}
					/>
				{/if}
				<Button
					size="sm"
					variant="ghost"
					icon="icon-[lucide--x]"
					label="Close {kind}"
					onclick={onclose}
				/>
			{/snippet}
		</PaneTabs>
		<div
			role="tabpanel"
			id="{prefix}-panel-0"
			aria-labelledby="{prefix}-tab-0"
			class="flex min-h-0 flex-1 flex-col"
		>
			{@render children()}
		</div>
	</dialog>
</div>
