<script lang="ts">
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import AgentAvatar from '@geordi/ui/AgentAvatar.svelte';
	import Markdown from '../Markdown.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import { permissionIcons, setupDifference, type MemberSetup } from './agent-setup.ts';
	import { memberRow, memberSection } from './outline-rows.ts';
	import type TeamRun from './TeamRun.svelte';
	import {
		activityQuery,
		isWorking,
		sessionId,
		sessionsOf,
		type Member,
		type TeamRoster
	} from './team-work.ts';
	import OutlineNode from '@geordi/ui/OutlineNode.svelte';
	import { useOutline } from '@geordi/ui/outline';
	import { resolve } from '$app/paths';
	import { createAttachmentKey } from 'svelte/attachments';
	import { contextMenu } from '#lib/ui/menu.svelte.ts';
	let {
		roster,
		id,
		runs,
		setupOf,
		inspect,
		inspected,
		removeMember
	}: {
		roster: TeamRoster;
		id: string;
		runs: Record<string, TeamRun | undefined>;
		setupOf: (session: Member) => MemberSetup;
		inspect: (event: MouseEvent, key: string) => void;
		/** The session whose conversation is open. */
		inspected?: string;
		removeMember?: (member: string) => void;
	} = $props();
	const { isOpen } = useOutline().folds;
	const factIcons = {
		Model: 'icon-[lucide--cpu]',
		Effort: 'icon-[lucide--gauge]'
	};
	// The label says “Permissions” already. Cut short, the sandboxed mode would read as the other.
	const short = (value: string) => value.replace('Full Permissions', 'Full');
	/** Two fit beside each other, also in a narrow pane: `Full → Sandboxed`. */
	const shorter = (value: string) => short(value).replace('Full (Sandboxed)', 'Sandboxed');
	/** Texts about a session's role. What it is told is as its own checkout has it (FDR-026). */
	function textsOf({ id: member, preset, worktreeId, description }: Member) {
		const config = runs[worktreeId]?.live.current?.config;
		const roles = config?.presets ?? [];
		// A model picked instead of the repository's roles is not told how they work together.
		const leads = member === id && !roster.legacy && (!!preset || !roles.length);
		const hint = 'As in the repository now. A session is told when it starts or resumes.';
		const texts = [
			{ section: 'role' as const, title: 'Role', text: description },
			{
				section: 'instructions' as const,
				title: 'Instructions',
				text: roles.find((role) => role.name === preset)?.instructions,
				hint
			},
			{
				section: 'workflow' as const,
				title: 'Workflow',
				text: leads ? config?.workflow : undefined,
				hint
			}
		];
		return texts.flatMap(({ text, ...rest }) => (text ? [{ ...rest, text }] : []));
	}
	// The lead stays, and so does who works in another repository: they are not on the team.
	function menuFor(member: Member) {
		if (!removeMember || member.id === id || member.archived || member.repoId) return;
		return {
			[createAttachmentKey()]: contextMenu(() => [
				{
					label: 'Remove from team',
					icon: 'icon-[lucide--user-minus]',
					onselect: () => removeMember(member.id)
				}
			])
		};
	}
</script>

{#each roster.members.values() as member (member.id)}
	{@const sessions = sessionsOf(member)}
	{@const key = memberRow(member.id).at(-1)!}
	{@const setup = setupOf(member)}
	{@const texts = textsOf(member)}
	<OutlineNode
		title={member.name}
		rowKey={key}
		count={texts.length + setup.facts.length + sessions.length}
		description={setup.full}
		class="h-full text-ink"
		row={menuFor(member)}
	>
		{#snippet beforeTitle()}
			<span class="mr-1 size-4 shrink-0 *:size-full">
				<TeamAvatar name={member.name} compact working={sessions.some(isWorking)} />
			</span>
		{/snippet}
		{#snippet summary()}
			{#if !isOpen(key)}
				<!-- The name comes first. Where what it runs on has no room beside it, that wraps out of
				     sight and leaves the provider's mark. Unfolded, its rows say it. -->
				<span
					aria-hidden="true"
					title={setup.full}
					data-setup
					class="flex h-6 min-w-5 flex-1 basis-0 flex-wrap justify-end gap-x-1.5 overflow-hidden text-sm whitespace-nowrap text-muted *:h-6"
				>
					<span class="grid place-items-center"><AgentAvatar agent={member.agent} bare /></span>
					{#if setup.brief}<span class="leading-6">{setup.brief}</span>{/if}
				</span>
			{/if}
			<span class="ml-auto flex shrink-0 items-center">
				{#if sessions.some((m) => m.asking)}<span class="item-meta text-accent-ink">
						Needs input
					</span>
				{:else if sessions.some(isWorking)}<Spinner />{/if}
			</span>
		{/snippet}

		{#each texts as { section, title, text, hint } (section)}
			<!-- Text, not rows. -->
			<OutlineNode rowKey={memberSection(member.id, section).at(-1)!} {title} count={0} {hint}>
				<div class="px-2 py-2 text-sm wrap-anywhere"><Markdown {text} fileLinks={null} /></div>
			</OutlineNode>
		{/each}
		{#each setup.facts as { label, value, next, full } (label)}
			<OutlineItem {label} title={full} class="shrink-0">
				{#snippet icon()}
					{#if label === 'Provider'}
						<span aria-hidden="true"><AgentAvatar agent={member.agent} bare /></span>
					{:else}
						<span
							class={[
								'size-4',
								label === 'Permissions'
									? setup.mode && permissionIcons[setup.mode]
									: factIcons[label]
							]}
						></span>
					{/if}
				{/snippet}
				{#snippet summary()}
					<!-- What runs now is the last to be cut short. -->
					<span class="flex min-w-0 flex-1 items-center justify-end gap-1 pl-1 text-sm">
						{#if next}
							<span class="max-w-3/4 shrink-0 truncate text-ink">{shorter(value)}</span>
							<span class="icon-[lucide--arrow-right] size-3.5 shrink-0" aria-hidden="true"></span>
							<span class="sr-only">, from the next turn:</span>
							<span class="truncate">{shorter(next)}</span>
						{:else}
							<span class="truncate">{short(value)}</span>
						{/if}
					</span>
				{/snippet}
			</OutlineItem>
		{/each}

		{#each sessions as m (sessionId(m))}
			<OutlineItem
				label={roster.sessionLabel(m)}
				title={roster.sessionLabel(m)}
				class="font-mono text-xs"
				href={resolve(`/workspaces/[id]${activityQuery(m)}`, { id })}
				onclick={(event) => inspect(event, sessionId(m))}
				current={sessionId(m) === inspected}
			>
				{#snippet icon()}<span class="icon-[lucide--git-branch] size-4"></span>{/snippet}
				{#snippet summary()}
					{@const other = setupDifference(setupOf(m), setup)}
					<span class="ml-auto flex max-w-1/2 shrink-0 items-center gap-1.5 pl-1">
						{#if other}<span class="truncate text-sm" title={setupOf(m).full}>{other}</span>{/if}
						{#if sessions.length > 1 && isWorking(m)}<Spinner />{/if}
					</span>
				{/snippet}
			</OutlineItem>
		{/each}
	</OutlineNode>
{/each}
