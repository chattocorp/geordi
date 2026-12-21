import { SvelteMap } from 'svelte/reactivity';
import type { ConversationSnapshot } from '@geordi/ui/pills';

// Only opaque tab IDs go in the saved layout. A snapshot belongs to this view.
export function conversationSnapshots(showTab: (id: string) => void) {
	const snapshots = new SvelteMap<string, ConversationSnapshot>();
	function showSnapshot(snapshot: ConversationSnapshot) {
		for (const [tab, existing] of snapshots) {
			if (existing.text === snapshot.text) return showTab(tab);
		}
		const tab = 'snapshot:' + crypto.randomUUID();
		snapshots.set(tab, snapshot);
		showTab(tab);
	}
	return { snapshots, showSnapshot };
}
