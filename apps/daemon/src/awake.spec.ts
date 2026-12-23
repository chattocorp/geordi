import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { holdAwake, keepAwake } from './awake.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup() {
	const state = { busy: false };
	const started: (EventEmitter & { kill: ReturnType<typeof vi.fn> })[] = [];
	const awake = keepAwake(
		() => state.busy,
		() => {
			const child = Object.assign(new EventEmitter(), { kill: vi.fn() });
			started.push(child);
			return child as unknown as ChildProcess;
		}
	);
	return { state, started, awake, wait: () => vi.advanceTimersByTime(5000) };
}

it('holds the computer awake only while agents are busy', () => {
	const { state, started, awake, wait } = setup();
	awake.set(true);
	wait();
	expect(started).toHaveLength(0);
	state.busy = true;
	wait();
	expect(started).toHaveLength(1);
	expect(started[0].kill).not.toHaveBeenCalled();
	state.busy = false;
	wait();
	expect(started[0].kill).toHaveBeenCalledOnce();
	state.busy = true;
	wait();
	expect(started).toHaveLength(2);
});

it('follows the setting at once, and is off until told', () => {
	const { state, started, awake, wait } = setup();
	state.busy = true;
	wait();
	expect(started).toHaveLength(0);
	awake.set(true);
	expect(started).toHaveLength(1);
	awake.set(false);
	expect(started[0].kill).toHaveBeenCalledOnce();
});

it('starts again when it was ended from outside', () => {
	const { state, started, awake, wait } = setup();
	state.busy = true;
	awake.set(true);
	started[0].emit('exit', null);
	wait();
	expect(started).toHaveLength(2);
});

it.each([
	['cannot start', 'error', new Error('ENOENT')],
	['is refused', 'exit', 1]
])('does not try again and again when it %s', (_, event, value) => {
	const { state, started, awake, wait } = setup();
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	state.busy = true;
	awake.set(true);
	started[0].emit(event, value);
	wait();
	expect(started).toHaveLength(1);
	expect(warn).toHaveBeenCalledOnce();
	warn.mockRestore();
	awake.set(true);
	expect(started).toHaveLength(2);
});

// Linux needs a logind to ask, which CI and containers may not have.
it.runIf(process.platform !== 'linux')(
	'asks this system, and ends with the process it is for',
	async () => {
		vi.useRealTimers();
		// long enough for PowerShell to start and find it
		const ms = process.platform === 'win32' ? 10_000 : 500;
		const owner = spawn(process.execPath, ['-e', `setTimeout(() => {}, ${ms})`]);
		const held = holdAwake(owner.pid);
		const ended = once(held, 'exit');
		await once(owner, 'exit');
		expect((await ended)[0]).toBe(0);
	},
	40_000
);
