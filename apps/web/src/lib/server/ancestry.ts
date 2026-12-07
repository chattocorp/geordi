/** A pull request under a goal (FDR-024), with the commits that say what it builds on. */
export type Placed = {
	repoId: string;
	branch: string;
	base: string | null;
	state: string;
	/** Its branch's latest commit upstream; for a merged one, the last it merged. */
	tip?: string;
	/** Its base branch's latest commit upstream, as the forge last compared them. */
	baseSha?: string;
};

type IsAncestor = (repoId: string, below: string, above: string) => boolean | undefined;

/**
 * The branch each pull request under a goal builds on, where the forge no longer says so: once
 * the pull request below merges, the forge moves the next one's base to the branch it merged
 * into. It still builds on the merged one where its branch holds that one's last commit, and
 * its base is known not to (a squash merged it): the nearest such merged pull request, if any.
 * Nothing is said while Git hasn't answered, nor where the forge didn't say what the base was.
 */
export function builtOn(pulls: Placed[], isAncestor: IsAncestor): Map<Placed, string> {
	const found = new Map<Placed, string>();
	for (const pull of pulls) {
		const { repoId, branch, tip, baseSha } = pull;
		// the same pull request may be listed twice: by a workspace that left it, and one on it
		const others = pulls.filter((other) => other.repoId === repoId && other.branch !== branch);
		if (!tip || !baseSha || others.some((other) => other.branch === pull.base)) continue;
		const below = others.filter(
			(merged): merged is Placed & { tip: string } =>
				merged.state === 'merged' &&
				!!merged.tip &&
				merged.tip !== tip &&
				merged.tip !== baseSha &&
				isAncestor(repoId, merged.tip, tip) === true &&
				isAncestor(repoId, merged.tip, baseSha) === false
		);
		const nearest = below.find((candidate) =>
			below.every(
				(other) =>
					other.tip === candidate.tip || isAncestor(repoId, other.tip, candidate.tip) === true
			)
		);
		if (nearest) found.set(pull, nearest.branch);
	}
	return found;
}

const RETRY_MS = 60_000;
/** How many answers are kept: a few for each pull request of every goal, with room to spare. */
const KEPT = 10_000;

/**
 * Whether one commit is in another's history, asked of the daemon (`ancestry`) a repository at
 * a time, and kept in memory: the answer for two commits never changes.
 */
export function createAncestry({
	ask,
	now = Date.now
}: {
	ask: (repoId: string, pairs: [string, string][]) => Promise<(boolean | null)[]>;
	now?: () => number;
}) {
	const known = new Map<string, boolean>();
	/** When asking a repository last failed: it isn't asked again for a minute. */
	const failedAt = new Map<string, number>();
	const wanted = new Map<string, Map<string, [string, string]>>();
	const asking = new Set<string>();
	const listeners = new Set<() => void>();
	const key = (repoId: string, below: string, above: string) => `${repoId}\n${below}\n${above}`;
	/** Keeps an answer; the oldest go once there are many: they are asked again if wanted. */
	const remember = (at: string, answer: boolean) => {
		known.delete(at);
		known.set(at, answer);
		if (known.size > KEPT) known.delete(known.keys().next().value!);
	};

	return {
		/** `undefined` while unknown: it is asked about at the next `flush`. */
		isAncestor(repoId: string, below: string, above: string): boolean | undefined {
			const at = key(repoId, below, above);
			if (known.has(at)) return known.get(at);
			if (asking.has(at)) return undefined;
			const pairs = wanted.get(repoId) ?? new Map<string, [string, string]>();
			wanted.set(repoId, pairs.set(at, [below, above]));
			return undefined;
		},
		/**
		 * Asks about everything wanted since the last time. Where that failed, it is asked again
		 * when next wanted, a minute later at the earliest.
		 */
		flush() {
			for (const [repoId, pairs] of wanted) {
				const failed = failedAt.get(repoId);
				if (failed !== undefined && now() - failed < RETRY_MS) continue;
				const keys = [...pairs.keys()];
				for (const at of keys) asking.add(at);
				void ask(repoId, [...pairs.values()])
					.then(
						(answers) => {
							// where Git couldn't tell yet (a commit not fetched), it is asked again later
							if (answers.some((answer) => answer === null)) failedAt.set(repoId, now());
							else failedAt.delete(repoId);
							keys.forEach((at, index) => {
								const answer = answers[index];
								if (typeof answer === 'boolean') remember(at, answer);
							});
							for (const listener of listeners) listener();
						},
						() => failedAt.set(repoId, now())
					)
					.finally(() => keys.forEach((at) => asking.delete(at)));
			}
			wanted.clear();
		},
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		}
	};
}
