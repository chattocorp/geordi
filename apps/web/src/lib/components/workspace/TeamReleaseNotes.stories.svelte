<script module lang="ts">
	import { expect, fn, waitFor, within } from 'storybook/test';
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import type { ReleaseNote, ReleasePlan } from '@geordi/protocol';
	import Outline from '@geordi/ui/Outline.svelte';
	import { ReleaseEditor } from './release-editor.svelte.ts';
	import TeamReleaseNotes from './TeamReleaseNotes.svelte';

	const { Story } = defineMeta({
		title: 'Geordi/TeamReleaseNotes',
		component: TeamReleaseNotes,
		render: template
	});

	function plan(...notes: ReleaseNote[]): ReleasePlan {
		return {
			tool: 'sweet-release',
			name: 'Sweet Release',
			problem: null,
			ask: null,
			packages: [
				{
					path: '.',
					name: 'chat',
					version: '2.3.1',
					bump: 'minor',
					nextVersion: '2.4.0',
					problems: [],
					notes
				}
			]
		};
	}
	const added: ReleaseNote = {
		path: '.sweet/quiet-room-owl.md',
		type: 'feature',
		breaking: false,
		body: 'Room owners can decide who may post in a room.',
		change: { kind: 'added' }
	};
	const reworded: ReleaseNote = {
		path: '.sweet/old-blue-fern.md',
		type: 'fix',
		breaking: false,
		body: 'Your invites no longer expire early. Links that you share stay valid for the full seven days, also when `chat` restarts.',
		change: {
			kind: 'edited',
			type: 'fix',
			breaking: false,
			body: 'Invites no longer expire early. Links that you share stay valid for a week, also when the server restarts.'
		}
	};
	const typeChanged: ReleaseNote = {
		...reworded,
		type: 'feature',
		change: { kind: 'edited', type: 'fix', breaking: false, body: reworded.body }
	};
	const madeBreaking: ReleaseNote = {
		...reworded,
		breaking: true,
		change: { kind: 'edited', type: 'fix', breaking: false, body: reworded.body }
	};
	const rewritten: ReleaseNote = {
		...reworded,
		body: 'You can now choose how long an invite stays valid. Open **Settings → Invites** to change it.',
		change: {
			kind: 'edited',
			type: 'fix',
			breaking: false,
			body: 'Fixed a timezone bug that made invites expire early.'
		}
	};

	// An agent changes the files while the person writes
	let current = $state.raw<ReleasePlan | null>(plan());
</script>

<!-- as in a Work card, and as in the Outline -->
{#snippet template(args: { plan?: ReleasePlan | null })}
	<!-- by itself, so that another plan leaves the draft alone -->
	{@const editor = new ReleaseEditor()}
	{@const props = {
		plan: args.plan,
		editor,
		open: true,
		onopen: fn(),
		onsave: fn(),
		onallow: fn()
	}}
	<div class="flex flex-wrap items-start gap-4">
		<div class="w-80 card p-2" role="group" aria-label="Work card">
			<TeamReleaseNotes {...props} />
		</div>
		<div class="w-96 sheet-quiet p-2 text-sm" role="group" aria-label="Outline">
			<Outline><TeamReleaseNotes {...props} /></Outline>
		</div>
	</div>
{/snippet}

<Story name="Added" args={{ plan: plan(added) }} />

<Story
	name="Reworded"
	args={{ plan: plan(reworded) }}
	play={async ({ canvas, userEvent }) => {
		const card = within(canvas.getByRole('group', { name: 'Work card' }));
		await expect(card.getByText('1 edited note')).toBeVisible();
		const removed = card.getAllByRole('deletion').map((mark) => mark.textContent);
		await expect(removed).toEqual(['Invites', 'a week', 'the server']);
		const inserted = card.getAllByRole('insertion').map((mark) => mark.textContent);
		await expect(inserted).toEqual(['Your invites', 'the full seven days', '`chat`']);
		await expect(card.getAllByRole('insertion')[0].closest('p')?.textContent).toBe(
			'Invites Your invites no longer expire early. Links that you share stay valid for a week the full seven days, also when the server `chat` restarts.'
		);
		// The pencil opens the text as it is now
		await userEvent.click(card.getByRole('button', { name: 'Edit old-blue-fern.md' }));
		await expect(card.getByRole('textbox')).toHaveValue(reworded.body);
		await userEvent.click(card.getByRole('button', { name: 'Cancel' }));
	}}
/>

<Story
	name="Type changed"
	args={{ plan: plan(typeChanged) }}
	play={async ({ canvas }) => {
		const card = within(canvas.getByRole('group', { name: 'Work card' }));
		await expect(card.getByText('1 edited note · 2.4.0')).toBeVisible();
		await expect(card.getByRole('img', { name: 'changed to' })).toBeVisible();
		await expect(card.queryByRole('deletion')).toBeNull();
	}}
/>

<Story name="Made breaking" args={{ plan: plan(madeBreaking) }} />

<Story name="Rewritten" args={{ plan: plan(rewritten) }} />

<Story name="Edited and added" args={{ plan: plan(reworded, added) }} />

<Story
	name="Note reverted while editing"
	asChild
	play={async ({ canvas, userEvent }) => {
		current = plan(reworded);
		const card = within(canvas.getByRole('group', { name: 'Work card' }));
		const input = () => card.findByRole('textbox', { name: 'Change note text' });
		const edit = () => card.findByRole('button', { name: 'Edit old-blue-fern.md' });
		await userEvent.click(await edit());
		await userEvent.clear(await input());
		await userEvent.type(await input(), 'My own words.');

		current = plan({ ...reworded, change: null });
		await expect(await card.findByRole('alert')).toHaveTextContent('no longer part of this work');
		await expect(await input()).toHaveValue('My own words.');
		await expect(await input()).toBeEnabled();
		await expect(card.getByRole('button', { name: 'Save' })).toBeDisabled();

		await expect(card.getByText('Unsaved note')).toBeVisible();
		await expect(await input()).toHaveFocus();

		// The plan can't be read, or not even asked for
		current = { ...plan(), problem: 'sweet is not installed on this machine' };
		await waitFor(() =>
			expect(card.getByRole('alert')).toHaveTextContent('until the release plan can be read')
		);
		await expect(await input()).toHaveValue('My own words.');
		current = null;
		await waitFor(() => expect(card.queryByText(/couldn't be asked/)).toBeNull());
		await expect(await input()).toHaveValue('My own words.');
		await expect(card.getByRole('button', { name: 'Save' })).toBeDisabled();

		// Another note's pencil would replace the draft
		current = plan({ ...reworded, change: null }, added);
		await card.findByText('quiet-room-owl.md');
		await expect(card.queryByRole('button', { name: 'Edit quiet-room-owl.md' })).toBeNull();
		await expect(await input()).toHaveValue('My own words.');

		current = plan(reworded);
		await waitFor(() => expect(card.queryByRole('alert')).toBeNull());
		await expect(await input()).toHaveValue('My own words.');
		await expect(card.getByRole('button', { name: 'Save' })).toBeEnabled();

		current = plan();
		await expect(await card.findByRole('alert')).toBeVisible();
		await userEvent.click(card.getByRole('button', { name: 'Cancel' }));
		await waitFor(() => expect(card.queryByText('Release notes')).toBeNull());

		current = plan(reworded);
		await userEvent.click(await edit());
		await userEvent.type(await input(), ' And more.');
		current = plan({ ...reworded, change: null });
		await card.findByRole('alert');
	}}
>
	{@render template({
		get plan() {
			return current;
		}
	})}
</Story>
