import { createContext, onDestroy } from 'svelte';
import { sessionId, type Member } from './team-work.ts';

type Thoughts = {
	note: (m: Member) => string | undefined;
	latest?: string;
	hovered?: string;
	focused?: string;
};
const [getThoughts, setThoughts] = createContext<Thoughts>();
export { getThoughts };

/** One automatic bubble across Work, even when several cards are busy. */
export function initThoughts(visible: () => (string | undefined)[], active: () => Member[]) {
	const thoughts = $state<Thoughts>({
		// A conversation on screen already shows its updates: the lead's in
		// Team Chat, and the one open above it.
		note: (m) => (m.asking || visible().includes(sessionId(m)) ? undefined : m.activity?.note)
	});
	let notes: Record<string, string> = {};
	let timer: ReturnType<typeof setTimeout>;
	$effect(() => {
		// A tool result or a card moving from worktree to PR is not a new update.
		const next: Record<string, string> = {};
		let latest: string | undefined;
		for (const m of active()) {
			const note = thoughts.note(m);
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
