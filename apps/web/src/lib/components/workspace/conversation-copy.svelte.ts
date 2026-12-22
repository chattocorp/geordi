import { onDestroy } from 'svelte';
import { contextMenu, type MenuEntry } from '#lib/ui/menu.svelte.ts';

export function tabCopy(items: () => MenuEntry[]) {
	let feedback = $state<'Copied' | 'Copy failed' | ''>('');
	let reset: ReturnType<typeof setTimeout>;
	onDestroy(() => clearTimeout(reset));
	async function copy(markdown: string) {
		clearTimeout(reset);
		try {
			await navigator.clipboard.writeText(markdown);
			feedback = 'Copied';
		} catch {
			feedback = 'Copy failed';
		}
		reset = setTimeout(() => (feedback = ''), 1800);
	}
	// The shared tab owns the button and its padding. Include both and keyboard invocation.
	function menu(node: HTMLElement) {
		const tab = node.closest<HTMLElement>('[role=tab]')?.parentElement;
		if (!tab) return;
		return contextMenu(items)(tab);
	}
	return {
		menu,
		copy,
		get feedback() {
			return feedback;
		}
	};
}
export function conversationCopy(
	read: () => string | null | undefined,
	label: () => string = () => 'Copy conversation',
	/** What else the tab's menu offers. */
	more: () => MenuEntry[] = () => []
) {
	const clipboard = tabCopy(() => {
		const item = command();
		return item ? [...more(), item] : more();
	});
	function command() {
		const markdown = read();
		if (markdown === undefined) return;
		return {
			label: label(),
			icon: 'icon-[lucide--copy]',
			disabled: !markdown,
			onselect: () => {
				if (markdown) void clipboard.copy(markdown);
			}
		};
	}
	return {
		menu: clipboard.menu,
		command,
		get feedback() {
			return clipboard.feedback;
		}
	};
}
export type ConversationCopy = ReturnType<typeof conversationCopy>;
