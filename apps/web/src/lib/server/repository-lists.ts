import * as v from 'valibot';
import type { repositoryList, RepositoryList } from '@geordi/upstream';
import { problemOf } from '#lib/problem.ts';

export const listRequest = v.tuple([
	v.string(),
	v.picklist(['pull', 'issue']),
	v.picklist(['open', 'yours', 'closed']),
	v.pipe(v.string(), v.maxLength(200)),
	v.pipe(v.number(), v.safeInteger(), v.minValue(1))
]);
type Request = v.InferOutput<typeof listRequest>;
type List = [id: Request[0], kind: Request[1], filter: Request[2], search: Request[3]];
type Snapshot = { pages: RepositoryList[]; looking: boolean; problem?: string };
type ReadPage = (
	after?: string,
	options?: Parameters<typeof repositoryList>[5]
) => Promise<RepositoryList>;

/** Shares the list across windows and refreshes the pages they have open from the start. */
export function createRepositoryLists(source: (list: List) => Promise<ReadPage>) {
	type Entry = {
		list: List;
		value: Snapshot;
		followers: Map<() => void, number>;
		timer?: NodeJS.Timeout;
		idle?: NodeJS.Timeout;
		under?: Promise<void>;
	};
	const entries = new Map<string, Entry>();
	const keyOf = (request: Request) => JSON.stringify(request.slice(0, 4));
	const depth = (entry: Entry) => Math.max(0, ...entry.followers.values());

	function publish(entry: Entry, value: Snapshot) {
		entry.value = value;
		for (const changed of entry.followers.keys()) changed();
	}

	async function readPages(entry: Entry, mode: 'initial' | 'extend' | 'refresh') {
		const read = await source(entry.list);
		const pages = mode === 'extend' ? [...entry.value.pages] : [];
		let after = pages.at(-1)?.next;
		while (pages.length < depth(entry) && (pages.length === 0 || after)) {
			const page = await read(after, {
				force: mode === 'refresh',
				onStale: (page) => {
					if (!entry.value.pages.length) publish(entry, { pages: [page], looking: true });
				}
			});
			pages.push(page);
			after = page.next;
		}
		return pages;
	}

	function look(entry: Entry, mode: 'initial' | 'extend' | 'refresh') {
		if (entry.under) return entry.under;
		entry.under = readPages(entry, mode)
			.then(
				(pages) => publish(entry, { pages, looking: false }),
				(error) =>
					publish(entry, {
						...entry.value,
						looking: false,
						problem: problemOf(error, 'Could not read this list upstream.')
					})
			)
			.finally(() => (entry.under = undefined));
		publish(entry, { ...entry.value, looking: true });
		return entry.under;
	}

	return {
		read(request: Request): Snapshot {
			const value = entries.get(keyOf(request))?.value;
			return value
				? { ...value, pages: value.pages.slice(0, request[4]) }
				: { pages: [], looking: false };
		},
		follow(request: Request, changed: () => void) {
			const key = keyOf(request);
			const [id, kind, filter, search, count] = request;
			const entry: Entry = entries.get(key) ?? {
				list: [id, kind, filter, search],
				value: { pages: [], looking: false },
				followers: new Map()
			};
			entries.set(key, entry);
			clearTimeout(entry.idle);
			entry.followers.set(changed, count);
			if (!entry.timer) {
				entry.timer = setInterval(() => void look(entry, 'refresh'), 60_000);
				entry.timer.unref();
			}
			if (!entry.value.pages.length) void look(entry, 'initial');
			else if (count > entry.value.pages.length && entry.value.pages.at(-1)?.next)
				void look(entry, 'extend');

			return () => {
				entry.followers.delete(changed);
				if (entry.followers.size) return;
				clearInterval(entry.timer);
				entry.timer = undefined;
				// Keep the cursor briefly so that Show more can change the subscription depth.
				entry.idle = setTimeout(() => entries.delete(key), 30_000);
				entry.idle.unref();
			};
		},
		refresh(request: Request) {
			const entry = entries.get(keyOf(request));
			if (entry?.followers.size) return look(entry, 'refresh');
		},
		recover() {
			for (const entry of entries.values()) {
				if (entry.followers.size && entry.value.problem) void look(entry, 'refresh');
			}
		}
	};
}
