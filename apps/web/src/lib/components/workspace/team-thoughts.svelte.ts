import { createContext, onDestroy } from 'svelte';
import { sessionId, type Member } from './team-work.ts';

type Thoughts = { latest?: string; hovered?: string; focused?: string };
const [getThoughts, setThoughts] = createContext<Thoughts>();
export { getThoughts };

/** One automatic bubble across Work, even when several cards are busy. */
export function initThoughts(active: () => Member[]) {
	const thoughts = $state<Thoughts>({});
	let notes: Record<string, string> = {};
	let timer: ReturnType<typeof setTimeout>;
	$effect(() => {
		// A tool result or a card moving from worktree to PR is not a new update.
		const next: Record<string, string> = {};
		let latest: string | undefined;
		for (const m of active()) {
			const note = !m.asking && m.activity?.note;
			if (!note) continue;
			const key = sessionId(m);
			next[key] = note;
			if (notes[key] !== note) latest = key;
		}
		notes = next;
		if (!latest) return;
		thoughts.latest = latest;
		clearTimeout(timer);
		timer = setTimeout(() => (thoughts.latest = undefined), 7000);
	});
	onDestroy(() => clearTimeout(timer));
	return setThoughts(thoughts);
}
