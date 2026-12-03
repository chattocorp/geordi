import { afterEach, expect, it, vi } from 'vitest';
import type { RepositoryList } from '@geordi/upstream';
import { createRepositoryLists, listRequest } from './repository-lists.ts';
import type { InferOutput } from 'valibot';

type Request = InferOutput<typeof listRequest>;
const first: Request = ['widgets', 'issue', 'closed', 'keyboard', 1];
const second: Request = ['widgets', 'issue', 'closed', 'keyboard', 2];
const page = (number: string, next?: string): RepositoryList => ({
	items: [{ kind: 'issue', number, title: number, url: '', state: 'closed', draft: false }],
	next
});

afterEach(() => vi.useRealTimers());

it('extends the loaded pages and rebuilds them with new cursors on the shared timer', async () => {
	vi.useFakeTimers();
	const read = vi
		.fn<(after?: string) => Promise<RepositoryList>>()
		.mockResolvedValueOnce(page('1', 'old'))
		.mockResolvedValueOnce(page('2'))
		.mockResolvedValueOnce(page('3', 'new'))
		.mockResolvedValueOnce(page('1'));
	const lists = createRepositoryLists(async () => read);
	const closeFirst = lists.follow(first, vi.fn());
	await vi.advanceTimersByTimeAsync(0);
	closeFirst();
	const closeSecond = lists.follow(second, vi.fn());
	const closeAnother = lists.follow(first, vi.fn());
	await vi.advanceTimersByTimeAsync(0);
	expect(read.mock.calls.map(([after]) => after)).toEqual([undefined, 'old']);
	expect(lists.read(second).pages).toHaveLength(2);
	expect(lists.read(first).pages).toHaveLength(1);

	await vi.advanceTimersByTimeAsync(60_000);
	expect(read.mock.calls.map(([after]) => after)).toEqual([undefined, 'old', undefined, 'new']);
	expect(lists.read(second).pages).toEqual([page('3', 'new'), page('1')]);
	closeSecond();
	closeAnother();
	await vi.advanceTimersByTimeAsync(60_000);
	expect(read).toHaveBeenCalledTimes(4);
});

it('keeps all displayed pages when a refresh fails partway through and retries from the start', async () => {
	vi.useFakeTimers();
	const read = vi
		.fn(async () => page('unused'))
		.mockResolvedValueOnce(page('1', 'old'))
		.mockResolvedValueOnce(page('2'))
		.mockResolvedValueOnce(page('3', 'new'))
		.mockRejectedValueOnce(new Error('The forge is unavailable.'))
		.mockResolvedValueOnce(page('4'));
	const source = vi.fn(async () => read);
	const lists = createRepositoryLists(source);
	const close = lists.follow(second, vi.fn());
	await vi.advanceTimersByTimeAsync(0);
	await lists.refresh(second);
	expect(source).toHaveBeenLastCalledWith(['widgets', 'issue', 'closed', 'keyboard']);
	expect(lists.read(second)).toEqual({
		pages: [page('1', 'old'), page('2')],
		problem: 'The forge is unavailable.',
		looking: false
	});

	await lists.refresh(second);
	expect(read).toHaveBeenLastCalledWith(undefined, expect.objectContaining({ force: true }));
	expect(lists.read(second)).toEqual({ pages: [page('4')], looking: false });
	close();
});
