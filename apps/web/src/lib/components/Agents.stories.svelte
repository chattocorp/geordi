<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import {
		PERMISSION_MODES,
		type AgentExecutables,
		type Harness,
		type Preset
	} from '@geordi/protocol';
	import { expect, userEvent, within } from 'storybook/test';
	import WorkspaceTeam from './workspace/WorkspaceTeam.svelte';
	import { availablePresets } from '#lib/available-presets.ts';
	import ReplyComposer from '@geordi/ui/ReplyComposer.svelte';
	import Composer from '@geordi/ui/Composer.svelte';
	import ComposerButton from '@geordi/ui/ComposerButton.svelte';
	import Providers from './Providers.svelte';
	import AgentAvatar from '@geordi/ui/AgentAvatar.svelte';
	import HarnessPicker, { type HarnessChoice } from './workspace/HarnessPicker.svelte';

	const { Story } = defineMeta({ title: 'Geordi/Agents' });

	const efforts = ['low', 'medium', 'high', 'xhigh', 'max'];
	const permissionModes = [...PERMISSION_MODES];
	const harnesses: Harness[] = [
		{
			agent: 'claude',
			models: ['Fable', 'Opus', 'Sonnet'].map((name) => ({
				id: name.toLowerCase(),
				name,
				efforts
			})),
			efforts,
			permissionModes
		},
		// a CLI that says nothing about its models: there is nothing to choose
		{ agent: 'codex', models: [], efforts: [], permissionModes },
		{
			agent: 'opencode',
			models: [
				{ id: 'opencode/big-pickle', name: 'Big Pickle', efforts: [] },
				{
					id: 'opencode/beam-free',
					name: 'Beam Free',
					efforts: ['low', 'medium', 'high', 'xhigh', 'max']
				}
			],
			efforts: [],
			permissionModes
		}
	];
	// a repository's agents (FDR-026)
	const presets: Preset[] = [
		{
			name: 'reviewer',
			label: 'Reviewer',
			description:
				'Reviews a branch for bugs, design, tests and documentation, and reports what must be fixed; changes no code.',
			agent: 'claude',
			model: 'opus',
			effort: 'high'
		},
		{
			name: 'docs',
			label: 'Docs writer',
			description: 'Writes and updates documentation.',
			agent: 'claude',
			model: 'sonnet'
		},
		{
			name: 'chores',
			label: 'Chores',
			description: 'Small, mechanical changes.',
			agent: 'opencode'
		}
	];
</script>

<script lang="ts">
	let presetChoice = $state<HarnessChoice>({ agent: 'claude', settings: {}, preset: 'reviewer' });
	let defaultChoice = $state<HarnessChoice>({ agent: 'opencode', settings: {} });
	let identifyClaude = $state(false);
	let executables = $state<AgentExecutables>({ codex: '/opt/geordi/bin/codex-openrouter' });
	let choice = $state<HarnessChoice>({
		agent: 'claude',
		settings: { claude: { model: 'opus', effort: 'high', permissionMode: 'auto' } }
	});
</script>

<Story name="Avatars" asChild>
	<div class="flex flex-wrap items-center gap-4">
		<AgentAvatar agent="claude" />
		<AgentAvatar agent="codex" />
		<AgentAvatar agent="opencode" />
		<AgentAvatar agent="claude" size="sm" />
		<AgentAvatar agent="codex" size="sm" />
		<AgentAvatar agent="opencode" size="sm" />
	</div>
</Story>

<Story
	name="Switch provider"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const pick = async () => {
			await userEvent.click(canvas.getByRole('button', { name: 'Model: Opus' }));
			await userEvent.click(await canvas.findByRole('option', { name: /Codex/ }));
		};
		await pick();
		await userEvent.click(await canvas.findByRole('button', { name: 'Cancel' }));
		await pick();
		await userEvent.click(await canvas.findByRole('button', { name: 'Switch provider' }));
		await expect(await canvas.findByRole('button', { name: 'Model: Codex' })).toBeVisible();
	}}
>
	<div class="flex items-center gap-1">
		<HarnessPicker {harnesses} {choice} confirmProvider onchange={(next) => (choice = next)} />
	</div>
</Story>

<Story name="Picker" asChild>
	<div class="flex items-center gap-1">
		<HarnessPicker {harnesses} {choice} onchange={(next) => (choice = next)} />
	</div>
</Story>

<!-- a repository with agents of its own: listed first; one picked fixes model and effort -->
<Story name="Picker with the repository's agents" asChild>
	<div class="flex items-center gap-1">
		<HarnessPicker
			{harnesses}
			{presets}
			choice={presetChoice}
			onchange={(next) => (presetChoice = next)}
		/>
	</div>
</Story>

<!-- the reply box of a workspace started as one of them: its name, then its model -->
<Story name="Picker for a workspace started as an agent" asChild>
	<div class="flex items-center gap-1">
		<HarnessPicker
			harnesses={[harnesses[0]]}
			{choice}
			startedAs="Reviewer"
			onchange={(next) => (choice = next)}
		/>
	</div>
</Story>

<!-- a workspace set to Sandboxed, on a computer that can't sandbox agents: kept, and marked -->
<Story name="Picker with an unavailable mode" asChild>
	<div class="flex items-center gap-1">
		<HarnessPicker
			harnesses={harnesses.map((harness) => ({
				...harness,
				permissionModes: ['auto', 'full-access']
			}))}
			choice={{ agent: 'claude', settings: { claude: { permissionMode: 'sandboxed' } } }}
			onchange={() => {}}
		/>
	</div>
</Story>

<!-- on a computer that can't sandbox agents (Windows): no Sandboxed mode, Full Permissions by default -->
<Story name="Picker without a sandbox" asChild>
	<div class="flex items-center gap-1">
		<HarnessPicker
			harnesses={harnesses.map((harness) => ({
				...harness,
				permissionModes: ['auto', 'full-access']
			}))}
			choice={{ agent: 'claude', settings: {} }}
			onchange={() => {}}
		/>
	</div>
</Story>

<!-- each agent's models with what its usage limits leave (open the list to see them) -->
<Story name="Picker with usage" asChild>
	<div class="flex items-center gap-1">
		<HarnessPicker
			{harnesses}
			{choice}
			limits={{
				claude: [
					{ name: '5h', minutes: 300, usedPercent: 35, status: 'ok' },
					{ name: 'Week', minutes: 10080, usedPercent: 50, status: 'ok' }
				],
				codex: [{ name: '5h', minutes: 300, usedPercent: 82, status: 'warning' }]
			}}
			onchange={(next) => (choice = next)}
		/>
	</div>
</Story>

<Story name="Reported OpenCode defaults" asChild>
	<div class="flex items-center gap-1">
		<HarnessPicker
			{harnesses}
			choice={defaultChoice}
			sessionModel={{ requested: {}, model: 'opencode/beam-free', effort: 'low' }}
			onchange={(next) => (defaultChoice = next)}
		/>
	</div>
</Story>

<Story name="Provider status" asChild>
	<Providers harnesses={[harnesses[0]]} active={['claude']} />
</Story>

<Story name="Identify Geordi to Claude Code" asChild>
	<Providers
		harnesses={[harnesses[0]]}
		active={[]}
		{identifyClaude}
		onidentify={(on) => (identifyClaude = on)}
	/>
</Story>

<Story name="Daemon offline" asChild>
	<Providers harnesses={null} active={[]} />
</Story>

<Story
	name="Executable paths"
	asChild
	play={async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const path = canvas.getByRole('textbox', { name: 'OpenCode executable' });
		const save = canvas.getByRole('button', { name: 'Save executable paths' });
		await expect(save).toBeDisabled();
		await userEvent.type(path, 'opencode');
		await userEvent.click(save);
		await expect(await canvas.findByText('Enter an absolute path for OpenCode.')).toBeVisible();
		await expect(path).toHaveValue('opencode');
		await userEvent.clear(path);
		await userEvent.type(path, '/opt/geordi/bin/opencode');
		await userEvent.click(save);
		await expect(await canvas.findByText('Saved')).toBeVisible();
		await expect(path).toHaveValue('/opt/geordi/bin/opencode');
		await expect(save).toBeDisabled();
	}}
>
	<Providers
		{harnesses}
		active={[]}
		{executables}
		onsavexecutables={async (change) => {
			if (change.opencode === 'opencode') throw new Error('Enter an absolute path for OpenCode.');
			executables = { ...executables, ...change };
		}}
		{identifyClaude}
		onidentify={(on) => (identifyClaude = on)}
	/>
</Story>

{#snippet creation(roles: Preset[])}
	{@const installed = harnesses.slice(0, 2)}
	{@const available = availablePresets(roles, installed)}
	<div class="mx-auto max-w-3xl">
		<Composer
			rows={5}
			placeholder="What should we work on?"
			form={{ onsubmit: (event: SubmitEvent) => event.preventDefault() }}
		>
			{#snippet header()}
				{#if !available.length || presetChoice.preset}<WorkspaceTeam {roles} {available} />{/if}
			{/snippet}
			{#snippet footer()}
				<HarnessPicker
					harnesses={installed}
					presets={roles}
					team={!!available.length}
					choice={available.length ? presetChoice : choice}
					onchange={(next) => {
						if (available.length) presetChoice = next;
						else choice = next;
					}}
				/>
				<ComposerButton
					type="submit"
					variant="primary"
					icon="icon-[lucide--arrow-up]"
					class="ml-auto"
				>
					Start workspace
				</ComposerButton>
			{/snippet}
		</Composer>
	</div>
{/snippet}

<Story
	name="Choose a lead"
	asChild
	play={async ({ canvas, userEvent }) => {
		expect(canvas.getByRole('status')).toHaveTextContent('Chores');
		expect(canvas.getByRole('list', { name: 'Team' })).not.toHaveTextContent('Chores');
		await userEvent.type(canvas.getByRole('textbox'), 'Review the branch');
		await userEvent.click(canvas.getByRole('button', { name: 'Team lead: Reviewer' }));
		await userEvent.click(await canvas.findByRole('option', { name: /Docs writer/ }));
		expect(canvas.getByRole('button', { name: 'Team lead: Docs writer' })).toBeVisible();
		expect(canvas.getByRole('textbox')).toHaveTextContent('Review the branch');
	}}
>
	{@render creation(presets)}
</Story>
<!-- a model instead of the team: nobody else starts, so the team is not shown -->
<Story
	name="Choose a model instead of the team"
	asChild
	play={async ({ canvas, userEvent }) => {
		await userEvent.click(canvas.getByRole('button', { name: /^Team lead: / }));
		expect(await canvas.findByText('Team lead')).toBeVisible();
		expect(canvas.getByText('Claude Code', { selector: 'p' })).toBeVisible();
		expect(canvas.getByText(/Choose a repository role/)).toBeVisible();
		await userEvent.click(canvas.getByRole('option', { name: /^Claude Code Sonnet/ }));
		expect(canvas.getByRole('button', { name: 'Model: Sonnet' })).toBeVisible();
		expect(canvas.getByRole('button', { name: /^Reasoning effort/ })).toBeVisible();
		expect(canvas.queryByRole('list', { name: 'Team' })).toBeNull();

		await userEvent.click(canvas.getByRole('button', { name: 'Model: Sonnet' }));
		await userEvent.click(await canvas.findByRole('option', { name: /Reviewer/ }));
		expect(canvas.getByRole('button', { name: 'Team lead: Reviewer' })).toBeVisible();
		expect(canvas.queryByRole('button', { name: /^Reasoning effort/ })).toBeNull();
		expect(canvas.getByRole('list', { name: 'Team' })).toBeVisible();

		await userEvent.click(canvas.getByRole('button', { name: 'Team lead: Reviewer' }));
		await userEvent.type(await canvas.findByRole('combobox'), 'claude-next-9');
		await userEvent.click(await canvas.findByRole('option', { name: /with Claude/ }));
		expect(canvas.getByRole('button', { name: 'Model: claude-next-9' })).toBeVisible();
	}}
>
	{@render creation(presets)}
</Story>
<Story
	name="No available roles"
	asChild
	play={async ({ canvas }) => {
		expect(canvas.getByRole('status')).toHaveTextContent('Choose a model');
		expect(canvas.getByRole('button', { name: 'Model: Opus' })).toBeVisible();
		expect(canvas.queryByRole('list', { name: 'Team' })).toBeNull();
	}}
>
	{@render creation(presets.slice(2))}
</Story>

<Story
	name="Compact reply"
	asChild
	play={async ({ canvas }) => {
		const permissions = canvas.getByRole('button', {
			name: 'Permission mode: Full Permissions (Sandboxed)'
		});
		const send = canvas.getByRole('button', { name: 'Send' });
		await expect(canvas.getByText('Sandbox')).toBeVisible();
		await expect(
			Math.abs(permissions.getBoundingClientRect().top - send.getBoundingClientRect().top)
		).toBeLessThan(4);
		await userEvent.click(permissions);
		await expect(
			canvas.getByRole('option', { name: 'Full Permissions (Sandboxed)' })
		).toHaveAccessibleDescription(/outside the worktree/);
	}}
>
	<div class="max-w-md">
		<ReplyComposer form={{ onsubmit: (event) => event.preventDefault() }} onstop={() => {}}>
			{#snippet options()}
				<HarnessPicker
					{harnesses}
					choice={{
						agent: 'claude',
						settings: { claude: { model: 'opus', effort: 'high', permissionMode: 'sandboxed' } }
					}}
					onchange={() => {}}
				/>
			{/snippet}
		</ReplyComposer>
	</div>
</Story>
