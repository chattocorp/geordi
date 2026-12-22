<script lang="ts">
	/**
	 * Which agent supervises this conversation (FDR-002), above its reply box: the person
	 * writes to the agent directly all the same, and can go to its supervisor from here.
	 */
	let {
		title,
		href,
		onmessage
	}: {
		title: string;
		href: string;
		onmessage?: (event: MouseEvent) => void;
	} = $props();
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -- the caller supplies a resolved URL -->
<p class="flex min-w-0 items-center gap-2 pr-3 pb-2 pl-4 text-sm text-muted">
	<span class="icon-[lucide--bot] size-4 shrink-0" aria-hidden="true"></span>
	<span class="min-w-0 truncate">
		Supervised by <a {href} onclick={onmessage} class="font-medium text-ink hover:underline">
			{title}
		</a>
	</span>
</p>
<!-- eslint-enable svelte/no-navigation-without-resolve -->
