/**
 * Answers from the forge that are kept for a while and read again ahead of the next ask, so
 * that what someone opens is there at once. An answer younger than `fresh` is given as it
 * is; one younger than `keep` is given too, and read again for next time; an older one is
 * read before it is given. Reads under way are shared; a failed read is not kept.
 */
export function createReadAhead<T>({ fresh = 30_000, keep = 10 * 60_000, size = 200 } = {}) {
	const known = new Map<string, { at: number; read: Promise<T> }>();
	const reading = new Map<string, Promise<T>>();

	function readAgain(key: string, read: () => Promise<T>) {
		const under = reading.get(key);
		if (under) return under;
		const answer = read();
		reading.set(key, answer);
		answer.then(
			() => {
				known.delete(key);
				known.set(key, { at: Date.now(), read: answer });
				if (known.size > size) known.delete(known.keys().next().value!);
			},
			() => {}
		);
		void answer.finally(() => reading.delete(key)).catch(() => {});
		return answer;
	}

	return (key: string, read: () => Promise<T>): Promise<T> => {
		const was = known.get(key);
		const age = was ? Date.now() - was.at : Infinity;
		if (was && age < keep) {
			if (age >= fresh) void readAgain(key, read).catch(() => {});
			return was.read;
		}
		return readAgain(key, read);
	};
}
