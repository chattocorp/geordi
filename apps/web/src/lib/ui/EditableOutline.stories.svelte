<script module lang="ts">
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import Outline from '@geordi/ui/Outline.svelte';
	import EditableOutline from './EditableOutline.svelte';

	import { applyOutline, type OutlineList, type SaveOutline } from '#lib/editable-outline.ts';
	const { Story } = defineMeta({ title: 'UI/Editable Outline', component: EditableOutline });
	const plan: OutlineList = {
		version: 0,
		items: [
			{
				id: 'a',
				text: 'Ask **every** `guest_kind` about the [invite flow](https://example.com)',
				checked: false,
				description:
					'Start with *new* guests.\nShare notes.\n\n- Who invited them?\n- What did they try **first**?\n\n```\npnpm guests --list\n```'
			},
			{
				id: 'b',
				parentId: 'a',
				text: 'Schedule `3` calls',
				checked: true,
				description: '1. Pick a day\n2. ~~Write~~ call them'
			},
			{ id: 'c', text: 'Prototype', checked: false }
		]
	};
	let list = $state.raw(plan);
	const save: SaveOutline = async (change) =>
		(list = applyOutline(
			list,
			change.kind === 'add' ? { ...change, id: crypto.randomUUID() } : change
		));
</script>

<!-- Editing is tested with a real keyboard and pointer in EditableOutline.svelte.spec.ts. -->
<Story
	name="Formatted"
	asChild
	beforeEach={() => {
		list = plan;
	}}
>
	<Outline class="max-w-md sheet-quiet p-2">
		<EditableOutline title="Plan" itemName="step" {list} {save} />
	</Outline>
</Story>

<Story
	name="Empty"
	asChild
	beforeEach={() => {
		list = { version: 0, items: [] };
	}}
>
	<Outline class="max-w-md sheet-quiet p-2">
		<EditableOutline title="Plan" itemName="step" {list} {save} />
	</Outline>
</Story>

<!-- "Schedule 3 calls" is completed because its parent is, not on its own. -->
<Story
	name="Completed parent"
	asChild
	beforeEach={() => {
		list = {
			version: 0,
			items: plan.items.map((item) => ({ ...item, checked: item.id === 'a' }))
		};
	}}
>
	<Outline class="max-w-md sheet-quiet p-2">
		<EditableOutline title="Plan" itemName="step" {list} {save} />
	</Outline>
</Story>

<!-- "Schedule 3 calls" is hidden. -->
<Story
	name="Completed hidden"
	asChild
	beforeEach={() => {
		list = plan;
	}}
>
	<Outline class="max-w-md sheet-quiet p-2">
		<EditableOutline title="Plan" itemName="step" {list} {save} hideCompleted />
	</Outline>
</Story>

<Story
	name="All completed and hidden"
	asChild
	beforeEach={() => {
		list = { version: 0, items: plan.items.map((item) => ({ ...item, checked: true })) };
	}}
>
	<Outline class="max-w-md sheet-quiet p-2">
		<EditableOutline title="Plan" itemName="step" {list} {save} hideCompleted />
	</Outline>
</Story>
