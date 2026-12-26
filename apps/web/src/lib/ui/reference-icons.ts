import TeamAvatar from '@geordi/ui/TeamAvatar.svelte';
import { referenceLook, type PullTitle } from '@geordi/ui/references';
import { mount, unmount } from 'svelte';

export function referenceIcon(text: string, icon: string | null) {
	const node = document.createElement('span');
	node.setAttribute('aria-hidden', 'true');
	node.className = 'reference-icon';
	if (icon) node.classList.add(icon);
	const avatar = icon
		? undefined
		: mount(TeamAvatar, { target: node, props: { name: text.slice(1), inline: true } });
	return {
		node,
		destroy: () => {
			if (avatar) void unmount(avatar);
			node.remove();
		}
	};
}

/** Add graphics after Markdown rendering. Keep them out of the editor's source HTML. */
export function decorateReferences(parent: HTMLElement, pulls?: PullTitle) {
	const cleanups = Array.from(
		parent.querySelectorAll<HTMLElement>('.reference-pill:not([data-pill] *)'),
		(pill) => {
			const text = pill.textContent ?? '';
			const saved = pill.getAttribute('title');
			const look = referenceLook(
				text,
				pill.dataset.pullUrl ?? pill.getAttribute('href') ?? '',
				saved,
				pulls
			);
			pill.classList.add(...look.tone.split(' '));
			pill.title = look.title;
			const icon = referenceIcon(text, look.icon);
			pill.prepend(icon.node);
			return () => {
				icon.destroy();
				pill.classList.remove(...look.tone.split(' '));
				if (saved === null) pill.removeAttribute('title');
				else pill.title = saved;
			};
		}
	);
	return () => cleanups.forEach((cleanup) => cleanup());
}
