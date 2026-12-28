/** How soon to ask again about what nobody could say anything of. */
export const RETRY_MS = 20_000;
/** The longest wait before asking again about what keeps failing. */
const MAX_RETRY_MS = 10 * 60_000;

/** How long to wait after so many failures in a row. */
export const retryAfter = (failures: number) =>
	Math.min(RETRY_MS * 2 ** (failures - 1), MAX_RETRY_MS);

export const reason = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** Something upstream that teams want to know of, and what is known of it. */
export type Lookup<Item, Value> = Item & {
	/** Who wants to know. */
	teams: Set<string>;
	/** When it was last known how it stands, or that there was no telling. */
	at: number;
	/** `undefined` until its forge answered; `null` if there is none to read. */
	value?: Value | null;
	/** How soon to ask again, going by the last answer. */
	refreshAfterMs: number;
	/** How many times in a row there was no telling. */
	failures: number;
	/** Something happened that may have changed it. */
	stale: boolean;
	/** The read under way. */
	reading?: Promise<void>;
	/** Another one whenever it was supplied: a read begun before that is out of date. */
	revision: number;
};

export type Answer<Value> = {
	value: Value | null;
	refreshAfterMs: number;
	/** It says no more than no answer: asked again as after a failure. */
	failed?: boolean;
};

/** What to show of it: `undefined` until there is something to say, `null` if it is unavailable. */
export const shownOf = <Value>({
	value,
	failures
}: Pick<Lookup<object, Value>, 'value' | 'failures'>) =>
	// once may be a hiccup; twice is worth saying
	value === undefined && failures > 1 ? null : value;

/**
 * What is known of things upstream that teams want to know of (linked issues, reported pull
 * requests): each read once for all of them, and kept in memory (ADR-003). What to read, when
 * and how much at once is up to its user, who goes through `entries`.
 */
export function createLookups<Item extends object, Value>(options: {
	/** Told when something else is to be shown of an entry. */
	tell: (entry: Lookup<Item, Value>, teams: Set<string>) => void;
	/** Told when one cannot be read: once until it can. */
	warn: (entry: Lookup<Item, Value>, problem: string) => void;
	now: () => number;
}) {
	type Entry = Lookup<Item, Value>;
	const { tell, warn, now } = options;
	const entries = new Map<string, Entry>();

	/** The entry at `key`: a new one if there is none, made of `item`. */
	function entryOf(key: string, item: Item, refreshAfterMs = 0): Entry {
		const entry = entries.get(key) ?? {
			...item,
			teams: new Set<string>(),
			at: 0,
			refreshAfterMs,
			failures: 0,
			stale: false,
			revision: 0
		};
		entries.set(key, entry);
		return entry;
	}

	return {
		entries,
		entryOf,

		/**
		 * Notes which teams want which entries, and returns those that came or went. Entries
		 * nobody wants any more stay, without a team, until their user deletes them.
		 */
		want(wants: Iterable<{ team: string; entry: Entry }>): Map<Entry, Set<string>> {
			const wanted = new Map<Entry, Set<string>>();
			for (const { team, entry } of wants)
				wanted.set(entry, (wanted.get(entry) ?? new Set()).add(team));
			const changed = new Map<Entry, Set<string>>();
			for (const entry of entries.values()) {
				const teams = wanted.get(entry) ?? new Set();
				changed.set(entry, entry.teams.symmetricDifference(teams));
				entry.teams = teams;
			}
			return changed;
		},

		/** Whether to ask again: `afterMs` after an answer, or later and later after failures. */
		isDue: (entry: Entry, afterMs: number) =>
			!entry.reading && now() - entry.at >= (entry.failures ? retryAfter(entry.failures) : afterMs),

		/** Takes over what is known from elsewhere. It counts for more than a read under way. */
		supply(entry: Entry, value: Value) {
			Object.assign(entry, { value, at: now(), failures: 0, stale: false });
			entry.revision++;
			tell(entry, entry.teams);
		},

		/**
		 * Reads an entry with `load`, or waits for the read under way. What was known stands if
		 * there is no telling.
		 */
		read(entry: Entry, load: () => Promise<Answer<Value>>): Promise<void> {
			return (entry.reading ??= (async () => {
				const { revision } = entry;
				entry.stale = false;
				const answer = await load().catch((error: unknown) => ({ error }));
				entry.reading = undefined;
				if (entry.revision !== revision) return;
				const before = shownOf(entry);
				entry.at = now();
				if ('error' in answer) {
					entry.failures++;
					if (entry.failures === 1) warn(entry, reason(answer.error));
				} else {
					const { value, refreshAfterMs, failed } = answer;
					const same = !!value && JSON.stringify(value) === JSON.stringify(entry.value);
					// One that was there and cannot be read now has not become another.
					if (!same && (value || !entry.value)) entry.value = value;
					entry.refreshAfterMs = refreshAfterMs;
					entry.failures = failed ? entry.failures + 1 : 0;
				}
				if (shownOf(entry) !== before) tell(entry, entry.teams);
			})());
		}
	};
}
