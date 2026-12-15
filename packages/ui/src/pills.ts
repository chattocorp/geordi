/** Offsets in the unabridged message (LF line endings). */
export type Pill = { from: number; to: number; kind: 'file' | 'folder' | 'skill' | 'text' };
export type CheckPaths = (paths: string[]) => PromiseLike<('file' | 'folder' | null)[]>;

export function validPills(value: unknown, length: number): value is Pill[] {
	let end = 0;
	return (
		Array.isArray(value) &&
		value.every((p) => {
			if (
				!p ||
				!['file', 'folder', 'skill', 'text'].includes(p.kind) ||
				!Number.isInteger(p.from) ||
				!Number.isInteger(p.to) ||
				p.from < end ||
				p.to <= p.from ||
				p.to > length
			)
				return false;
			end = p.to;
			return true;
		})
	);
}

export function offsetPills(pills: Pill[], by: number) {
	return pills.map((p) => ({ ...p, from: p.from + by, to: p.to + by }));
}

export function pathLines(text: string) {
	const lines = text.replace(/\n$/, '').split('\n');
	if (lines.length > 100) return;
	const paths = lines.map((line) => line.replace(/^"([^"]+)"$/, '$1'));
	if (
		paths.some(
			(path) =>
				!path ||
				path.length > 4096 ||
				path.trim() !== path ||
				/\p{Cc}/u.test(path) ||
				path.includes('://') ||
				(!path.includes('/') && !/^[\w.-]+$/.test(path))
		)
	)
		return;
	return paths;
}
