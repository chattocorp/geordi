import { flushSync } from 'svelte';
import { expect, it } from 'vitest';
import { connect, follow } from './live.svelte.ts';

const sent: Record<string, unknown>[] = [];
class FakeSocket {
	static readonly OPEN = 1;
	readyState = 1;
	onopen?: () => void;
	onmessage?: (event: { data: string }) => void;
	onclose?: () => void;
	onerror?: () => void;
	constructor() {
		queueMicrotask(() => this.onopen?.());
	}
	send(data: string) {
		sent.push(JSON.parse(data));
	}
	close() {}
}

it('keeps following a view while its key stays the same', async () => {
	globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
	connect({ port: 1, token: 'test' });
	await Promise.resolve();

	let session = $state({ worktreeId: 'a' });
	const cleanup = $effect.root(() => void follow('workspace', () => session.worktreeId));
	flushSync();
	expect(sent).toEqual([{ follow: 1, view: 'workspace', key: 'a' }]);

	// A team update brings a new object for the same session
	session = { worktreeId: 'a' };
	flushSync();
	expect(sent).toHaveLength(1);

	session = { worktreeId: 'b' };
	flushSync();
	expect(sent.slice(1)).toEqual([{ drop: 1 }, { follow: 2, view: 'workspace', key: 'b' }]);
	cleanup();
});
