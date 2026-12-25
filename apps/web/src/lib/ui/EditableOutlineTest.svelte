<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import Outline from '@geordi/ui/Outline.svelte';
	import EditableOutline from './EditableOutline.svelte';

	let props: Pick<ComponentProps<typeof EditableOutline>, 'list' | 'save'> = $props();
</script>

<!-- What the tests with a real keyboard and pointer mount. -->
<Outline class="m-4 w-80 sheet-quiet p-2">
	<EditableOutline title="Plan" itemName="step" {...props} />
</Outline>
