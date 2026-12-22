<script lang="ts">
	import { AUTO_GRACE_MS, type AutoMode } from '#lib/auto-mode.ts';

	let {
		auto,
		pause,
		sidebar = false
	}: { auto: Pick<AutoMode, 'phase' | 'due'>; pause: () => void; sidebar?: boolean } = $props();
	const due = $derived(auto.due);
	let now = $state(Date.now());
	$effect(() => {
		if (!due) return;
		const timer = setInterval(() => (now = Date.now()), 100);
		return () => clearInterval(timer);
	});
	const remaining = $derived(due ? Math.min(AUTO_GRACE_MS, Math.max(0, due - now)) : 0);
	const followUp = $derived(auto.phase === 'follow-up');
	const checks = $derived(auto.phase === 'checks' && !due);
	const status = $derived(
		followUp
			? 'Checking for follow-up'
			: checks
				? 'Waiting for checks'
				: due
					? `Continuing in ${Math.ceil(remaining / 1000)}s`
					: 'Auto Mode active'
	);
</script>

<button
	type="button"
	class={[
		'group/auto relative grid shrink-0 place-items-center rounded-full',
		sidebar
			? 'size-6 bg-sunken text-muted hover:bg-hover hover:text-ink focus-visible:bg-hover focus-visible:text-ink'
			: 'size-7 bg-accent text-on-accent hover:brightness-105'
	]}
	aria-label="Pause Auto Mode"
	title={status + ' · Click to pause'}
	onclick={pause}
>
	{#if due}
		<svg
			aria-hidden="true"
			viewBox="0 0 28 28"
			class="absolute inset-0 size-full -rotate-90 fill-none stroke-current"
			stroke-width="1.5"
		>
			<circle cx="14" cy="14" r="11.5" class="opacity-20" />
			<circle
				cx="14"
				cy="14"
				r="11.5"
				pathLength="1"
				stroke-dasharray="1"
				stroke-dashoffset={1 - remaining / AUTO_GRACE_MS}
				stroke-linecap="round"
			/>
		</svg>
	{/if}
	<span
		aria-hidden="true"
		class={[
			'size-3.5 group-hover/auto:hidden group-focus-visible/auto:hidden',
			followUp
				? 'icon-[heroicons--sparkles-solid]'
				: checks
					? 'icon-[lucide--hourglass]'
					: 'icon-[heroicons--play-solid]',
			!sidebar && !checks && (!due || followUp) && 'motion-safe:animate-pulse'
		]}
	></span>
	<span
		aria-hidden="true"
		class="icon-[heroicons--pause-solid] hidden size-3.5 group-hover/auto:block group-focus-visible/auto:block"
	></span>
</button>
