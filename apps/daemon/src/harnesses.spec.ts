import { expect, it, vi } from 'vitest';
import { createHarnesses } from './harnesses.ts';

const offers = vi.hoisted(() =>
	vi.fn(async (program: string) => ({ models: [], efforts: [program] }))
);
vi.mock('./agents/program.ts', () => ({
	agentProgram: (_agent: string, _env: unknown, path?: string) => path
}));
vi.mock('./agents/adapter.ts', () => ({ adapterFor: async () => ({ offers }) }));
vi.mock('./sandbox.ts', () => ({ canSandbox: () => false }));

it('shares discovery across reconnects and ignores a slow result after the executable changes', async () => {
	const publish = vi.fn();
	const agents = await createHarnesses(publish);
	const slow = Promise.withResolvers<void>();
	offers.mockImplementationOnce(async (program) => {
		await slow.promise;
		return { models: [], efforts: [program] };
	});
	const old = agents.useExecutables({ codex: 'old' });
	const reconnect = agents.useExecutables({ codex: 'old' });
	await agents.useExecutables({ codex: 'new' });
	slow.resolve();
	await Promise.all([old, reconnect]);
	expect(offers.mock.calls).toEqual([['old'], ['new']]);
	expect(agents.executables.codex).toBe('new');
	expect(agents.current[0].efforts).toEqual(['new']);
	expect(agents.current[0].permissionModes).not.toContain('sandboxed');
	expect(publish).toHaveBeenCalledExactlyOnceWith(agents.current);
	await agents.useExecutables({});
	expect(agents.current).toEqual([]);
	await agents.useExecutables({ codex: 'new' });
	expect(offers).toHaveBeenCalledTimes(3);
});
