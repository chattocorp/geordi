/**
 * Answers from the forge that are kept for a while and read again ahead of the next ask, so
 * that what someone opens is there at once. An answer younger than `fresh` is given as it
 * is; one younger than `keep` is given too, and read again for next time; an older one is
 * read before it is given. Views that can show both answers receive the stale value
 * through `onStale`. Reads under way are shared; a failed read is not kept.
 */
export function createReadAhead<T>({ fresh = 30_000, keep = 10 * 60_000, size = 200 } = {}) {
	const known = new Map<string, { at: number; value: T }>();
	const reading = new Map<string, Promise<T>>();

	function readAgain(key: string, read: () => Promise<T>) {
		const under = reading.get(key);
		if (under) return under;
		const answer = read();
		reading.set(key, answer);
		answer.then(
			(value) => {
				known.delete(key);
				known.set(key, { at: Date.now(), value });
				if (known.size > size) known.delete(known.keys().next().value!);
			},
			() => {}
		);
		void answer.finally(() => reading.delete(key)).catch(() => {});
		return answer;
	}

	return (
		key: string,
		read: () => Promise<T>,
		{ force = false, onStale }: { force?: boolean; onStale?: (value: T) => void } = {}
	): Promise<T> => {
		const was = known.get(key);
		const age = was ? Date.now() - was.at : Infinity;
		if (force) return readAgain(key, read);
		if (was && age < keep) {
			if (age >= fresh) {
				const next = readAgain(key, read);
				if (onStale) {
					onStale(was.value);
					return next;
				}
				void next.catch(() => {});
			}
			return Promise.resolve(was.value);
		}
		return readAgain(key, read);
	};
}
