import { expect, it } from 'vitest';
import type { Harness } from '@geordi/protocol';
import { memberSetup, setupDifference } from './agent-setup.ts';
import type { Member } from './team-work.ts';

const harnesses: Harness[] = [
	{
		agent: 'claude',
		models: [
			{ id: 'opus', name: 'Opus', efforts: ['high'] },
			{ id: 'haiku', name: 'Haiku', efforts: [] }
		],
		efforts: ['high'],
		permissionModes: ['auto', 'full-access']
	},
	{
		agent: 'opencode',
		models: [{ id: 'some/big', name: 'Big', efforts: ['high'] }],
		efforts: [],
		permissionModes: ['auto', 'full-access']
	}
];
const session = (settings: Partial<Member>) => ({ agent: 'claude', ...settings }) as Member;

it('says what was chosen, by the names on offer', () => {
	const chosen = session({ model: 'opus', effort: 'xhigh', permissionMode: 'sandboxed' });
	expect(memberSetup(chosen, harnesses)).toMatchObject({
		brief: 'Opus · Extra high',
		full: 'Claude Code · Opus · Extra high effort · Full Permissions (Sandboxed)'
	});
	// Its provider may not be on offer, or not yet.
	expect(memberSetup(session({ model: 'opus-5' })).full).toBe(
		'Claude Code · opus-5 · Default effort'
	);
	expect(memberSetup(session({ model: 'haiku' }), harnesses).full).toBe(
		'Claude Code · Haiku · Full Permissions'
	);
});

it('leaves what was not chosen to the provider, unless the session says what it is', () => {
	expect(memberSetup(session({}), harnesses)).toMatchObject({
		brief: '',
		full: 'Claude Code · Default model · Default effort · Full Permissions'
	});
	const open = session({ agent: 'opencode', permissionMode: 'auto' });
	const reported = { requested: {}, model: 'some/big', effort: 'high' };
	expect(memberSetup(open, harnesses, reported)).toMatchObject({
		brief: 'Big · High',
		full: 'OpenCode · Big (default) · High effort (default) · Configured permissions'
	});
	// What it reported before another model was chosen no longer holds.
	expect(memberSetup({ ...open, model: 'other' }, harnesses, reported).brief).toBe('other');
});

it('says what runs, and what of it changes with the next turn', () => {
	const settings = { model: 'opus', effort: 'high', permissionMode: 'full-access' } as const;
	const working = (next: Partial<Member>) =>
		memberSetup(session({ ...settings, ...next, runningSettings: settings }), harnesses);
	expect(working({ permissionMode: 'sandboxed' })).toMatchObject({
		brief: 'Opus · High',
		permissions: 'Full Permissions',
		change: 'From the next turn: Full Permissions (Sandboxed)',
		full: 'Claude Code · Opus · High effort · Full Permissions. From the next turn: Full Permissions (Sandboxed)'
	});
	expect(working({ model: 'haiku', effort: undefined }).change).toBe('From the next turn: Haiku');
	expect(memberSetup(session(settings), harnesses).change).toBe('');

	// Only what was chosen changes, also where the session reported its defaults.
	const reported = { requested: {}, model: 'some/big', effort: 'high' };
	for (const [effort, name] of [
		['low', 'Low'],
		['high', 'High']
	])
		expect(
			memberSetup(session({ agent: 'opencode', effort, runningSettings: {} }), harnesses, reported)
		).toMatchObject({ brief: 'Big · High', change: `From the next turn: ${name} effort` });
});

it('tells models of one name apart by their IDs', () => {
	const two = ['a/big', 'b/big'].map((id) => ({ id, name: 'Big', efforts: [] }));
	const offers = [{ ...harnesses[1], models: two }];
	const [a, b] = two.map(({ id }) =>
		memberSetup(session({ agent: 'opencode', model: id }), offers)
	);
	expect(a.brief).toBe('a/big');
	expect(setupDifference(b, a)).toBe('b/big');
});

it('says only what differs between two sessions', () => {
	const of = (settings: Partial<Member>) => memberSetup(session(settings), harnesses);
	const current = of({ model: 'opus', effort: 'high' });
	expect(setupDifference(of({ model: 'opus', effort: 'high' }), current)).toBeUndefined();
	expect(setupDifference(of({ model: 'haiku' }), current)).toBe('Haiku');
	expect(setupDifference(of({}), current)).toBe('Claude Code default');
	expect(
		setupDifference(of({ model: 'opus', effort: 'high', permissionMode: 'auto' }), current)
	).toBe('Auto Mode');
});
