/** The two markers stay at the ends as the content changes. */
export function watchScrollEdges(list: HTMLElement) {
	const top = list.firstElementChild!;
	const bottom = list.lastElementChild!;
	const observer = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				list.classList.toggle(
					entry.target === top ? 'more-above' : 'more-below',
					!entry.isIntersecting
				);
			}
		},
		// a pixel's leeway: rows of fractional height can leave the end a hair out of reach
		{ root: list, rootMargin: '1px' }
	);
	observer.observe(top);
	observer.observe(bottom);
	return () => observer.disconnect();
}
