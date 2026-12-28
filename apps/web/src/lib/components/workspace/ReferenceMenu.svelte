<script lang="ts">
	import TeamAvatar from '@geordi/ui/TeamAvatar.svelte';
	import { referenceLook, type PullTitle, type Reference } from '@geordi/ui/references';

	/** What a `#`, `@`, `$` or `/` can become, or an issue to link: a list at what is typed. The
	 * focus and the keyboard stay with the field. */
	let {
		id,
		label = 'References',
		items,
		active,
		box,
		choose,
		titles
	}: {
		id?: string;
		label?: string;
		items: Reference[];
		active: number;
		/** Where what is typed is, in the window. */
		box: { left: number; top: number; bottom: number };
		choose: (item: Reference) => void;
		titles?: PullTitle;
	} = $props();
	const above = $derived(box.bottom >= window.innerHeight / 2);
</script>

<!-- In the top layer: a pane it is in neither cuts it off nor moves it. -->
<div
	{id}
	popover="manual"
	role="listbox"
	aria-label={label}
	tabindex="-1"
	{@attach (node) => node.showPopover()}
	class="m-0 max-h-56 w-80 max-w-full overflow-y-auto card-float p-1 text-ink"
	style:inset="auto"
	style:left={Math.max(0, Math.min(box.left, window.innerWidth - 328)) + 'px'}
	style:top={above ? undefined : box.bottom + 'px'}
	style:bottom={above ? window.innerHeight - box.top + 'px' : undefined}
	onmousedown={(e) => e.preventDefault()}
>
	{#each items as entry, i (entry.href)}
		{@const look = referenceLook(entry.text, entry.href, entry.title, titles)}
		<div
			role="option"
			id={id && id + '-' + i}
			tabindex="-1"
			aria-selected={i === active}
			class={['menu-item cursor-pointer', i === active && 'item-picked']}
			{@attach (node) => {
				if (i === active) node.scrollIntoView({ block: 'nearest' });
			}}
			onmousedown={() => choose(entry)}
		>
			{#if look.icon}<span aria-hidden="true" class={['size-4 shrink-0', look.icon]}
				></span>{:else}<TeamAvatar name={entry.text.slice(1)} inline />{/if}
			<span class={['font-medium', entry.text.startsWith('#') ? 'shrink-0' : 'truncate']}>
				{entry.text}
			</span>
			{#if entry.description}<span class="truncate text-xs text-muted">
					{entry.description}
				</span>{/if}
		</div>
	{/each}
</div>
