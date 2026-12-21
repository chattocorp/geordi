import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cli = vi.hoisted(() => ({ answer: (): string => '' }));
vi.mock('node:child_process', async () => {
	const { promisify } = await import('node:util');
	const execFile = Object.assign(() => {}, {
		[promisify.custom]: async () => ({ stdout: cli.answer() })
	});
	return { execFile };
});

const MINUTE = 60_000;
const timesOut = () => {
	throw Object.assign(new Error('timed out'), { killed: true });
};

describe('forges', () => {
	beforeEach(() => {
		vi.resetModules();
		vi.useFakeTimers();
		for (const key of Object.keys(process.env))
			if (key.startsWith('FORGES_')) vi.stubEnv(key, undefined);
		vi.spyOn(console, 'warn').mockImplementation(() => {});
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	async function signedInAs() {
		const { forges } = await import('./registry.ts');
		return async () => (await forges()).parseUrl('https://github.com/a/b')?.provider.authKind;
	}

	it('keeps the last token when the GitHub CLI does not answer in time', async () => {
		const kind = await signedInAs();
		cli.answer = () => 'secret\n';
		expect(await kind()).toBe('token');
		vi.advanceTimersByTime(10 * MINUTE);
		cli.answer = timesOut;
		expect(await kind()).toBe('token');
	});

	it('is anonymous only briefly when the GitHub CLI has not answered yet', async () => {
		const kind = await signedInAs();
		cli.answer = timesOut;
		expect(await kind()).toBe('anonymous');
		cli.answer = () => 'secret';
		vi.advanceTimersByTime(MINUTE / 2);
		expect(await kind()).toBe('token');
	});

	it('forgets the token when signed out', async () => {
		const kind = await signedInAs();
		cli.answer = () => 'secret';
		expect(await kind()).toBe('token');
		vi.advanceTimersByTime(10 * MINUTE);
		cli.answer = () => {
			throw Object.assign(new Error('no oauth token found'), { code: 1, killed: false });
		};
		expect(await kind()).toBe('anonymous');
	});
});
