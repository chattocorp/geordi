<script module lang="ts">
	// Independent bits for the shell, paint and expression. A name keeps its face
	// across the composer, chat and diffs, even if the team changes order.
	const shells = ['crab', 'cat', 'squid', 'headset', 'saucer', 'owl', 'rabbit', 'sprout'];

	function avatar(name: string) {
		let bits = 2166136261;
		for (const letter of name.normalize())
			bits = Math.imul(bits ^ letter.codePointAt(0)!, 16777619);
		// Mix once more so numbered teammates get different silhouettes too.
		const shape = Math.imul(bits, 16777619) >>> 27;
		const cycle = 6000 + ((bits >>> 16) & 2047);
		return {
			shell: shells[shape % shells.length],
			tint: (bits >>> 14) % 6, // The six repository monogram tints.
			expression: (bits >>> 10) % 4,
			// Start just before either glance so teammates react promptly, at their own pace.
			cycle,
			delay: ((bits >>> 12) % 320) - (bits & 8 ? cycle * 0.46 : 0)
		};
	}
</script>

<script lang="ts">
	let {
		name,
		compact = false,
		inline = false,
		working = false
	}: {
		name: string;
		compact?: boolean;
		inline?: boolean;
		working?: boolean;
	} = $props();
	const { shell, tint, expression, cycle, delay } = $derived(avatar(name));
</script>

<svg
	aria-hidden="true"
	viewBox="0 0 36 36"
	class={[inline ? 'block size-4' : compact ? 'size-6' : 'size-7', 'shrink-0']}
	class:working
	style:--cycle={working ? cycle + 'ms' : undefined}
	style:--delay={working ? delay + 'ms' : undefined}
	style:--paint="var(--tint-{tint})"
	style:--detail="var(--tint-{tint}-ink)"
	fill="var(--shell)"
	stroke-linecap="round"
	stroke-linejoin="round"
>
	<g class="head">
		{#if shell === 'headset'}
			<path d="M4 20v-3a14 14 0 0 1 28 0v3" fill="none" stroke="var(--shell)" stroke-width="3" />
			<rect x="5" y="7" width="26" height="23" rx="11" />
			<rect x="1" y="13" width="34" height="12" rx="4" fill="var(--shade)" />
			<rect x="5" y="12" width="26" height="14" rx="6" />
			<rect x="7" y="12" width="22" height="14" rx="7" fill="var(--glass)" />
			<path d="M32 22q0 9-12 9" stroke="var(--shell)" stroke-width="2.5" fill="none" />
			<rect x="15" y="28" width="9" height="5" rx="2.5" fill="var(--glass)" />
			<rect x="16" y="29" width="7" height="3" rx="1.5" class="fill-running" />
		{:else if shell === 'cat'}
			<path d="M4 18 3 6Q3 2 7 4L14 9Q18 8 22 9L29 4Q33 2 33 6L32 18Q38 32 18 32T4 18" />
			<path d="m6 7 6 4-5 4zm24 0-6 4 5 4z" fill="var(--shade)" />
			<rect x="6" y="13" width="24" height="15" rx="7.5" fill="var(--glass)" />
			<path d="m1 20 4 1m-4 5 4-1m30-5-4 1m4 5-4-1" stroke="var(--shell)" stroke-width="2" />
			<path d="M15 23q1 3 3 0 2 3 3 0" fill="none" stroke="var(--shell)" stroke-width="1.6" />
		{:else if shell === 'owl'}
			<path d="M3 5q8 6 15 3 7 3 15-3l-2 9Q37 33 18 33T5 14z" />
			<path d="M13 8q5-4 10 0l-5 5z" fill="var(--shade)" />
			<g class="eyes">
				{#each [11, 25] as x (x)}
					<circle cx={x} cy="18" r="8" fill="var(--light)" />
					<g class="gaze">
						<circle cx={x} cy="18" r="5.6" fill="var(--glass)" />
						<circle
							cx={x + (expression & 1 ? -1 : 1)}
							cy={expression & 2 ? 16 : 20}
							r="2"
							fill="var(--light)"
						/>
					</g>
				{/each}
			</g>
			<path d="m14 23 4-2 4 2-4 6z" class="fill-running" />
		{:else if shell === 'squid'}
			<path d="M4 20Q5 4 18 4t14 16l2 8q-2 6-7 0-5 9-9 0-4 9-9 0-5 6-7 0z" />
			<path d="M10 12q2-4 7-4" stroke="var(--light)" stroke-width="2.5" fill="none" />
			<rect x="7" y="13" width="22" height="13" rx="6.5" fill="var(--glass)" />
		{:else if shell === 'saucer'}
			<path d="M5 22Q6 4 18 4t13 18z" />
			<ellipse cx="18" cy="24" rx="17" ry="7" fill="var(--shade)" />
			<ellipse cx="18" cy="22" rx="17" ry="6" />
			<circle cx="18" cy="16" r="9" fill="var(--glass)" />
			<circle
				class="eyes gaze"
				cx={expression & 1 ? 20 : 16}
				cy={expression & 2 ? 14 : 18}
				r="4"
				fill="var(--light)"
			/>
			<path d="M6 22h1m22 0h1" stroke="var(--light)" stroke-width="3" />
		{:else}
			{#if shell === 'sprout'}
				<path d="M18 14C3 13 6 2 6 2q10 0 12 9Q20 2 31 2q-1 12-13 12" />
				<path d="M18 14q-1-5-6-7" stroke="var(--shade)" stroke-width="2" fill="none" />
			{:else if shell === 'rabbit'}
				{#each [11, 25] as x (x)}
					<g transform="rotate({x < 18 ? -12 : 12} {x} 12)">
						<rect x={x - 4} y="1" width="8" height="18" rx="4" />
						<rect x={x - 1.5} y="4" width="3" height="10" rx="1.5" fill="var(--shade)" />
					</g>
				{/each}
			{:else}
				<path d="M8 21Q-4 14 4 6L6 12 10 8q4 6-2 13M28 21Q40 14 32 6L30 12 26 8q-4 6 2 13" />
				<path d="M12 27 7 32m17-5 5 5M8 24l-6 3m26-3 6 3" stroke="var(--shell)" stroke-width="3" />
			{/if}
			<rect x="4" y="11" width="28" height="21" rx={shell === 'crab' ? 6 : 10} />
			<rect x="7" y="14" width="22" height="14" rx="7" fill="var(--glass)" />
			<path d="M10 25h2m12 0h2" stroke="var(--shell)" stroke-width="2" />
		{/if}
		{#if shell !== 'owl' && shell !== 'saucer'}
			<g
				transform="translate(0 {shell === 'sprout' || shell === 'rabbit' || shell === 'crab'
					? 1
					: 0})"
				fill="none"
				stroke="var(--light)"
				stroke-width="3"
			>
				<g class="eyes gaze">
					{#if expression === 0}
						<path d="M13 17v4m10-4v4" />
					{:else if expression === 1}
						<path d="M11 20q2-5 4 0m6 0q2-5 4 0" />
					{:else if expression === 2}
						<path d="m12 17 2.5 2-2.5 2m12-4-2.5 2 2.5 2" />
					{:else}
						<path d="M13 17v4m8-1h4" />
					{/if}
				</g>
			</g>
		{/if}
	</g>
</svg>

<style>
	svg {
		--glass: light-dark(var(--ink), var(--frame));
		--light: light-dark(var(--surface), var(--ink));
		--shell: light-dark(color-mix(in oklab, var(--paint) 60%, var(--detail)), var(--detail));
		--shade: color-mix(in oklab, var(--shell) 66%, var(--glass));
	}

	/* In steps, for fewer frames to draw (as in `layout.css`). They count per keyframe. */
	@media (prefers-reduced-motion: no-preference) {
		.working .head {
			transform-origin: center;
			animation: tilt var(--cycle) steps(5) var(--delay) infinite;
		}

		.working .eyes {
			transform-box: fill-box;
			transform-origin: center;
			animation: blink var(--cycle) steps(1) var(--delay) infinite;
		}

		.working .gaze {
			animation: read var(--cycle) steps(3) var(--delay) infinite;
		}

		.working .eyes.gaze {
			animation-name: blink, read;
			animation-timing-function: steps(1), steps(3);
		}
	}

	@keyframes tilt {
		5%,
		16% {
			rotate: -5deg;
		}
		22%,
		48%,
		66% {
			rotate: 0deg;
		}
		54%,
		60% {
			rotate: 4deg;
		}
	}

	@keyframes read {
		3%,
		10%,
		56%,
		62% {
			translate: -1.6px -0.5px;
		}
		13%,
		19%,
		50%,
		53% {
			translate: 1.6px 0.6px;
		}
		22%,
		47%,
		65% {
			translate: 0;
		}
	}

	@keyframes blink {
		7%,
		11%,
		38%,
		42%,
		71%,
		75%,
		76%,
		80% {
			scale: 1 1;
		}
		8%,
		9%,
		39%,
		40%,
		72%,
		73%,
		77%,
		78% {
			scale: 1 0.14;
			/* shut at once, open by way of half */
			animation-timing-function: steps(2);
		}
	}
</style>
