import { describe, expect, it, vi } from 'vitest';
import { flushSync, tick } from 'svelte';
import type { Preset } from '@geordi/protocol';
import { repositoryPresets } from './presets.svelte.ts';

const reviewer: Preset = {
	name: 'reviewer',
	label: 'Reviewer',
	description: 'Reviews a branch.',
	agent: 'claude'
};

/** A remote command, as SvelteKit makes one: it counts its calls under way in state of its own. */
function command(answer: (asked: { repoId: string }) => Preset[]) {
	const state = $state({ pending: 0 });
	return vi.fn(async (asked: { repoId: string; base?: string }) => {
		state.pending++;
		await Promise.resolve();
		state.pending--;
		return { presets: answer(asked) };
	});
}

describe('repositoryPresets', () => {
	it('asks once for each question, though the command changes its own state', async () => {
		const load = command(() => [reviewer]);
		const asked = $state({ repoId: 'site' });
		let presets!: ReturnType<typeof repositoryPresets>;
		const stop = $effect.root(() => {
			presets = repositoryPresets(() => ({ ...asked }), load);
		});
		flushSync();
		await tick();
		await tick();
		expect(load).toHaveBeenCalledTimes(1);
		expect(presets.current).toEqual([reviewer]);

		asked.repoId = 'cli';
		flushSync();
		await tick();
		expect(load).toHaveBeenCalledTimes(2);
		expect(load).toHaveBeenLastCalledWith({ repoId: 'cli' });
		stop();
	});

	it('clears stale roles and ignores late replies while changing the base branch', async () => {
		const one = Promise.withResolvers<{ presets: Preset[] }>();
		const two = Promise.withResolvers<{ presets: Preset[] }>();
		let base = $state('main');
		let presets!: ReturnType<typeof repositoryPresets>;
		const stop = $effect.root(() => {
			presets = repositoryPresets(
				() => ({ repoId: 'site', base }),
				({ base }) =>
					base === 'main'
						? Promise.resolve({ presets: [reviewer] })
						: base === 'one'
							? one.promise
							: two.promise
			);
		});
		flushSync();
		await tick();
		expect(presets.current).toEqual([reviewer]);
		base = 'one';
		flushSync();
		expect(presets.pending).toBe(true);
		expect(presets.current).toEqual([]);
		base = 'two';
		flushSync();
		two.resolve({ presets: [] });
		await tick();
		one.resolve({ presets: [reviewer] });
		await tick();
		expect(presets.pending).toBe(false);
		expect(presets.current).toEqual([]);
		stop();
	});

	it('asks nothing while there is nothing to ask', () => {
		const load = command(() => []);
		const stop = $effect.root(() => {
			repositoryPresets(() => null, load);
		});
		flushSync();
		expect(load).not.toHaveBeenCalled();
		stop();
	});
});
