import { untrack } from 'svelte';
import type { Preset } from '@geordi/protocol';

/** Where to look for a repository's agents: a repository, and the branch work starts from. */
type Asked = { repoId: string; base?: string };

/**
 * The repository's agents (FDR-026) as the file on the branch work starts from has them,
 * asked again whenever `asked` changes; `null` while there is nothing to ask. An answer to
 * an earlier question that comes late is dropped.
 *
 * `load` is a remote command, which keeps state of its own (whether it is pending): called
 * where the effect would read that, each call would have the effect run again, forever.
 */
export function repositoryPresets(
	asked: () => Asked | null,
	load: (asked: Asked) => Promise<{ presets: Preset[] }>
) {
	let presets = $state<Preset[]>([]);
	$effect(() => {
		const question = asked();
		if (!question) return;
		let current = true;
		untrack(() => load(question)).then(
			(answer) => {
				if (current) presets = answer.presets;
			},
			() => {
				if (current) presets = [];
			}
		);
		return () => (current = false);
	});
	return {
		get current() {
			return presets;
		}
	};
}
