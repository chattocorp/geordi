<script lang="ts">
	import OutlineItem from '@geordi/ui/OutlineItem.svelte';
	import Spinner from '@geordi/ui/Spinner.svelte';
	import AgentAvatar from '@geordi/ui/AgentAvatar.svelte';
	import Markdown from '../Markdown.svelte';
	import TeamAvatar from './TeamAvatar.svelte';
	import { setupDifference, type MemberSetup } from './agent-setup.ts';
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
	/** What a session is told of its role, as its own checkout has it (FDR-026). */
	function toldTo({ id: member, preset, worktreeId }: Member) {
		const config = runs[worktreeId]?.live.current?.config;
		const roles = config?.presets ?? [];
		// A model picked instead of the repository's roles is not told how they work together.
		const leads = member === id && !roster.legacy && (!!preset || !roles.length);
		const texts = [
			{
				section: 'instructions' as const,
				title: 'Instructions',
				text: roles.find((role) => role.name === preset)?.instructions
			},
			{
				section: 'workflow' as const,
				title: 'Workflow',
				text: leads ? config?.workflow : undefined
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
	{@const told = toldTo(member)}
	<OutlineNode
		title={member.name}
		rowKey={key}
		count={told.length + sessions.length}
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
			<!-- The name comes first. Where what it runs on has no room beside it, that wraps out of
			     sight and leaves the provider's mark. Unfolded, it is in full underneath. -->
			<span
				aria-hidden="true"
				title={setup.full}
				data-setup
				class="flex h-6 min-w-5 flex-1 basis-0 flex-wrap justify-end gap-x-1.5 overflow-hidden text-sm whitespace-nowrap text-muted *:h-6"
			>
				<span class="grid place-items-center"><AgentAvatar agent={member.agent} bare /></span>
				{#if setup.brief && !isOpen(key)}<span class="leading-6">{setup.brief}</span>{/if}
			</span>
			{#if sessions.some((m) => m.asking)}<span class="item-meta text-accent-ink">
					Needs input
				</span>
			{:else if sessions.some(isWorking)}<Spinner />{/if}
		{/snippet}

		<!-- In line with the titles of the rows below. -->
		<div class="space-y-1 py-1 pr-2 pl-8 text-sm wrap-anywhere text-muted">
			{#if member.description}<p class="text-prose">{member.description}</p>{/if}
			<div>
				<!-- A line ends with a dot, and never starts with one. -->
				<p>{setup.runsOn.replaceAll(' ·', '\u00a0·')}</p>
				{#if setup.permissions}<p>{setup.permissions}</p>{/if}
				{#if setup.change}<p>{setup.change.replaceAll(' ·', '\u00a0·')}</p>{/if}
			</div>
		</div>
		{#each told as { section, title, text } (section)}
			<!-- Text, not rows. -->
			<OutlineNode
				rowKey={memberSection(member.id, section).at(-1)!}
				{title}
				count={0}
				hint="As in the repository now. A session is told when it starts or resumes."
			>
				<div class="px-2 py-2 text-sm wrap-anywhere"><Markdown {text} fileLinks={null} /></div>
			</OutlineNode>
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
