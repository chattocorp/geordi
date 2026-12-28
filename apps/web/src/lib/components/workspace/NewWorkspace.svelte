<script lang="ts" module>
	/** Whether the repository is to be chosen first, when the page for a new workspace is open. */
	const asked = $state({ repo: false });

	/** Asks for the repository picker of the page for a new workspace (Cmd+Shift+N). */
	export const pickRepo = () => (asked.repo = true);
</script>

<script lang="ts">
	import { workspaceReferences } from '#lib/references.svelte.ts';
	import { branchShortcut, submitOnEnter } from '@geordi/ui/keys';
	import { draft } from '#lib/drafts.svelte.ts';
	import { persisted } from '@geordi/ui/persisted';
	import AddRepository from '../AddRepository.svelte';
	import FirstRepository, { installAgent } from './FirstRepository.svelte';
	import MessageComposer from '#lib/components/MessageComposer.svelte';
	import ComposerButton from '@geordi/ui/ComposerButton.svelte';
	import RepoPicker from './RepoPicker.svelte';
	import WorkspaceTeam from './WorkspaceTeam.svelte';
	import { availablePresets } from '#lib/available-presets.ts';
	import BranchPicker from './BranchPicker.svelte';
	import { follow } from '#lib/live.svelte.ts';
	import type { Navigation } from '#lib/server/views.ts';
	import type { Limits } from '#lib/server/limits.ts';
	import {
		createWorkspace,
		findFiles,
		composerPaths,
		listPresets,
		listBranches
	} from '../../../routes/workspaces.remote';
	import { repositoryPresets } from './presets.svelte.ts';
	import HarnessPicker, { resolveChoice, type HarnessChoice } from './HarnessPicker.svelte';

	type Props = {
		/** The repositories to choose from. With just one, there is nothing to choose. */
		repos: { id: string; name: string }[];
		/** The repository picked to begin with; the first one, unless said otherwise. */
		preferred?: string;
		issue?: { title: string; url: string };
		label?: string;
		/** Whether the cursor starts in the text: on the page that is for starting a workspace. */
		focused?: boolean;
		/**
		 * A workspace to start in instead: what is written starts another conversation in it,
		 * with an agent that works in its directory.
		 */
		alongside?: string;
		/** Told of the repository the person picks here. */
		onpick?: (repoId: string) => void;
	};
	let { repos, preferred, issue, label, focused = false, alongside, onpick }: Props = $props();

	const fields = createWorkspace.fields;
	const { prompt, images } = fields;
	// Each time this is begun, it is begun empty: the form is one for the whole app, and
	// would otherwise still hold what the workspace before was started with.
	// What was written and not sent yet is still there when one comes back, though: one
	// draft for a new workspace, and one for each workspace to start a conversation in.
	prompt.set('');
	const draftKey = () =>
		alongside ? `alongside:${alongside}` : issue ? `issue:${preferred}:${issue.url}` : 'new';
	const written = draft(
		draftKey,
		() => prompt,
		() => (issue ? `${issue.title}\n${issue.url}` : '')
	);
	// (Starting one goes to it, so the form is not reset: the draft is forgotten here.)
	const form = createWorkspace.enhance(async ({ submit }) => {
		// Navigation can unmount this page before submit resolves.
		const key = draftKey();
		if (await submit()) written.clear(key);
	});

	/** The repository it begins in, as picked here, else as preferred. */
	let picked = $state<string>();
	function pick(id: string) {
		picked = id;
		onpick?.(id);
	}
	// Registration can finish before the navigation view delivers the new list.
	let available = $derived(repos);
	function added(repo: { id: string; name: string }) {
		if (!available.some(({ id }) => id === repo.id)) available = [...available, repo];
		pick(repo.id);
	}
	const target = $derived(picked ?? preferred);
	/** The repository picked, or the first one. */
	const repo = $derived(available.find((repo) => repo.id === target) ?? available[0]);

	// `undefined` until loaded, `null` while no daemon is connected: nothing to choose from
	const offered = follow<Navigation>('navigation');
	const explain = $derived(!alongside && offered.current?.workspaces.length === 0);
	let picker = $state<BranchPicker>();
	const branch = $derived(picker?.selectedBranch());
	const hasTask = $derived(!!prompt.value()?.trim() || written.images.length > 0);
	const harnesses = $derived(offered.current?.harnesses);
	// what each agent's usage limits leave, beside its models
	const limits = follow<Limits>('limits');
	// The next workspace starts out the way the last one was set up.
	const choice = persisted<HarnessChoice>('geordi:harness', { agent: 'claude', settings: {} });

	// Keyed on the ID alone: `repo` is a new object with every update of the live view, and a
	// new search function would have the composer start its file search over.
	const repoId = $derived(repo?.id);
	workspaceReferences(() => repoId);
	/**
	 * The branch its worktree starts from: `''` for where work in the repository starts, as
	 * it does again whenever another repository is picked.
	 */
	let base = $derived.by(() => {
		void repoId;
		return '';
	});

	/** The repository's agents (FDR-026), as the file on the branch work starts from has them. */
	const online = $derived(!!harnesses?.length);
	const presets = repositoryPresets(
		() => (repoId && online ? { repoId, base: base || undefined } : null),
		listPresets
	);
	const team = $derived(alongside ? [] : availablePresets(presets.current, harnesses ?? []));
	// Who was picked for this branch: one of its roles to lead the team, or a model to work
	// without it. The team is what the next workspace starts with again.
	let lead = $derived.by((): HarnessChoice | undefined => {
		void repoId;
		void base;
		return undefined;
	});
	const selection = $derived.by(() => {
		if (!team.length) return choice.current;
		const selected = lead;
		if (
			selected &&
			(!selected.preset ||
				team.some((role) => role.name === selected.preset && role.agent === selected.agent))
		)
			return selected;
		return { ...choice.current, agent: team[0].agent, preset: team[0].name };
	});
	const chosen = $derived(
		harnesses?.length && !presets.pending
			? resolveChoice(harnesses, selection, undefined, presets.current)
			: null
	);

	const searchFiles = $derived.by(() => {
		if (!repoId) return undefined;
		const scope = alongside ? { workspaceId: alongside } : { repoId };
		return (query: string) => findFiles({ ...scope, query });
	});
	let adding = $state<AddRepository>();
	let pickingRepo = $state(false);
	// only where repositories are to be chosen from: on the page for a new workspace
	$effect(() => {
		if (!focused || alongside || !asked.repo) return;
		asked.repo = false;
		pickingRepo = true;
	});
</script>

<!-- Where a workspace begins: say what should be done, pick who does it, how, and where. -->
{#if !alongside}
	<AddRepository bind:this={adding} onadded={added} />
{/if}
{#if !alongside && available.length === 0}
	<FirstRepository add={() => adding?.start()} missingAgent={harnesses?.length === 0} />
{:else}
	<MessageComposer
		allowEmpty
		bind:pills={written.pills}
		paths={(paths) =>
			composerPaths(alongside ? { workspaceId: alongside, paths } : { repoId: repo.id, paths })}
		files={searchFiles}
		bind:images={written.images}
		imageField={images.as('hidden', '[]')}
		{form}
		disabled={createWorkspace.pending > 0}
		{label}
		{focused}
		rows={alongside ? undefined : 5}
		placeholder={alongside
			? 'What should the agent do?'
			: explain && !written.images.length
				? 'Write your first message, or leave this blank to create a workspace without starting the agent.'
				: 'What should we work on?'}
		field={prompt.as('text')}
		onkeydown={(event) => {
			// Enter starts the workspace, but not while there is no daemon to run it
			if (chosen) submitOnEnter(event);
			else if (event.key === 'Enter' && !event.shiftKey) event.preventDefault();
		}}
		problems={[...(prompt.issues() ?? []), ...(images.issues() ?? [])].map(
			(problem) => problem.message
		)}
	>
		{#snippet header()}
			{#if !alongside && harnesses?.length && (!team.length || selection.preset)}<WorkspaceTeam
					roles={presets.current}
					available={team}
				/>{/if}
			<input {...fields.pills.as('hidden', '[]')} value={JSON.stringify(written.pills)} />
			<input {...fields.repoId.as('hidden', repo?.id ?? '')} />
			{#if alongside}<input {...fields.alongside.as('hidden', alongside)} />
			{:else}
				<input {...fields.base.as('hidden', base)} />
				<input {...fields.issue.as('hidden', issue?.url ?? '')} />
			{/if}
			{#if chosen}
				<input {...fields.agent.as('hidden', chosen.harness.agent)} />
				<input {...fields.model.as('hidden', chosen.model?.id ?? '')} />
				<input {...fields.effort.as('hidden', chosen.effort ?? '')} />
				<input {...fields.permissionMode.as('hidden', chosen.permissionMode)} />
				<input {...fields.preset.as('hidden', chosen.preset?.name ?? '')} />
				<input {...fields.presetLabel.as('hidden', chosen.preset?.label ?? '')} />
			{/if}
		{/snippet}
		{#snippet footer()}
			<div class={alongside ? 'flex min-w-0 flex-wrap items-center gap-1' : 'contents'}>
				<!-- the repository to work in -->
				{#if !alongside}
					<RepoPicker
						onadd={() => adding?.start()}
						repos={available}
						bind:open={pickingRepo}
						bind:value={() => repo.id, pick}
					/>
					<BranchPicker
						bind:this={picker}
						label="Start from"
						showLabel
						{listBranches}
						repoId={repo.id}
						bind:value={base}
						title="The branch to start from"
						shortcut={branchShortcut}
					/>
				{/if}
				{#if presets.pending}
					<!-- Who can be picked is not known yet. About as wide as the picker, so that the row
					     wraps alike; says so only when it takes a while. -->
					<span
						role="status"
						class="flex h-8 w-96 max-w-full items-center px-2 text-sm text-muted transition-opacity delay-500 starting:opacity-0"
					>
						Loading agents…
					</span>
				{:else if harnesses?.length}
					<HarnessPicker
						creating={!alongside}
						{harnesses}
						choice={selection}
						team={team.length > 0}
						limits={limits.current}
						presets={presets.current}
						onchange={(next) => {
							if (team.length) lead = next;
							// a team's lead is not remembered; a model is, for the next one without a team
							if (!team.length || !next.preset) choice.current = next;
						}}
					/>
				{:else if harnesses === null}
					<!-- agents run on a daemon: without one there is nobody to choose -->
					<span class="flex h-8 items-center gap-1.5 px-2 text-sm text-muted">
						<span class="icon-[lucide--unplug] size-3.5"></span>
						Waiting for the daemon
					</span>
				{:else if harnesses}
					<span class="text-sm text-muted">
						{installAgent}
					</span>
				{/if}
			</div>
			{#if alongside}
				<!-- a conversation like the others there: sent as they are -->
				<ComposerButton
					type="submit"
					variant="primary"
					icon="icon-[lucide--arrow-up]"
					label="Send"
					class="ml-auto"
					disabled={!chosen}
				/>
			{:else}
				<ComposerButton
					type="submit"
					variant="primary"
					icon={hasTask ? 'icon-[lucide--arrow-up]' : 'icon-[lucide--plus]'}
					class="ml-auto"
					disabled={!chosen}
				>
					{hasTask ? 'Start workspace' : 'Create workspace'}
				</ComposerButton>
			{/if}
		{/snippet}
	</MessageComposer>
	{#if explain}
		<p class="mt-4 text-center text-sm text-balance text-muted">
			Geordi will create a new branch {#if branch}
				from <code class="code-dense wrap-anywhere">{branch}</code>{/if} and check it out in a separate
			Git worktree.
		</p>
	{/if}
{/if}
