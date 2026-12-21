<script module lang="ts">
	/** The turning arrows of something under way, for what draws its icon itself (a `Button`). */
	export const progressIcon = 'icon-[lucide--refresh-cw] motion-safe:animate-checks-spin';
</script>

<script lang="ts">
	let { label, class: size = 'size-3.5' }: { label?: string; class?: string } = $props();
</script>

<span
	role={label ? 'img' : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : true}
	title={label}
	class={['shrink-0', progressIcon, size]}
></span>
