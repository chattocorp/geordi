import type { Attachment } from 'svelte/attachments';

/**
 * How many rows of a long list are drawn at a time: more as the end of what is drawn comes
 * near. (Not a virtualized list: one broke as the page rendered another workspace in the
 * background.)
 */
export const PAGE = 200;

/** For the element after the last row drawn: calls `more` as it comes near the screen. */
export const nearEnd =
	(more: () => void): Attachment<HTMLElement> =>
	(node) => {
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) more();
			},
			{ root: node.closest('.scroller'), rootMargin: '600px' }
		);
		observer.observe(node);
		return () => observer.disconnect();
	};
