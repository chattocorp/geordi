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
/** What each row says, by its label: `High`, or `High → Low` while a change waits. */
const rows = ({ facts }: ReturnType<typeof memberSetup>) =>
	Object.fromEntries(facts.map((f) => [f.label, f.value + (f.next ? ' → ' + f.next : '')]));
const session = (settings: Partial<Member>) => ({ agent: 'claude', ...settings }) as Member;

it('says what was chosen, by the names on offer', () => {
	const chosen = session({ model: 'opus', effort: 'xhigh', permissionMode: 'sandboxed' });
	expect(memberSetup(chosen, harnesses)).toMatchObject({
		brief: 'Opus · Extra high',
		full: 'Provider: Claude Code · Model: Opus · Effort: Extra high · Permissions: Full Permissions (Sandboxed)'
	});
	// Its provider may not be on offer, or not yet.
	expect(rows(memberSetup(session({ model: 'opus-5' })))).toEqual({
		Provider: 'Claude Code',
		Model: 'opus-5',
		Effort: 'Default'
	});
	// Haiku has no effort to choose.
	expect(rows(memberSetup(session({ model: 'haiku' }), harnesses))).toEqual({
		Provider: 'Claude Code',
		Model: 'Haiku',
		Permissions: 'Full'
	});
});

it('leaves what was not chosen to the provider, unless the session says what it is', () => {
	const unset = memberSetup(session({}), harnesses);
	expect(unset.brief).toBe('');
	expect(rows(unset)).toMatchObject({ Model: 'Default', Effort: 'Default' });
	const open = session({ agent: 'opencode', permissionMode: 'auto' });
	const reported = { requested: {}, model: 'some/big', effort: 'high' };
	expect(memberSetup(open, harnesses, reported).brief).toBe('Big · High');
	expect(rows(memberSetup(open, harnesses, reported))).toEqual({
		Provider: 'OpenCode',
		Model: 'Big (default)',
		Effort: 'High (default)',
		Permissions: 'Configured'
	});
	// What it reported before another model was chosen no longer holds.
	expect(memberSetup({ ...open, model: 'other' }, harnesses, reported).brief).toBe('other');
});

it('says what runs, and what of it changes with the next turn', () => {
	const settings = { model: 'opus', effort: 'high', permissionMode: 'full-access' } as const;
	const working = (next: Partial<Member>) =>
		memberSetup(session({ ...settings, ...next, runningSettings: settings }), harnesses);
	const tightened = working({ permissionMode: 'sandboxed' });
	expect(tightened.brief).toBe('Opus · High');
	expect(rows(tightened)).toEqual({
		Provider: 'Claude Code',
		Model: 'Opus',
		Effort: 'High',
		Permissions: 'Full → Sandbox'
	});
	expect(tightened.facts.at(-1)!.full).toBe(
		'Permissions: Full Permissions, from the next turn: Full Permissions (Sandboxed)'
	);
	// The next model may have no effort to choose.
	expect(rows(working({ model: 'haiku', effort: undefined }))).toMatchObject({
		Model: 'Opus → Haiku',
		Effort: 'High → None'
	});
	const back = {
		...session(settings),
		runningSettings: { ...settings, model: 'haiku', effort: undefined }
	};
	expect(rows(memberSetup(back, harnesses))).toMatchObject({
		Model: 'Haiku → Opus',
		Effort: 'None → High'
	});
	// A default that is not resolved may well have one.
	const pinned = { model: 'some/big' };
	for (const [effort, change] of [
		[undefined, 'High (default)'],
		['high', 'High → Default']
	]) {
		const runningSettings = { ...pinned, effort };
		const unpinned = session({ agent: 'opencode', runningSettings });
		const reported = { requested: runningSettings, model: 'some/big', effort: 'high' };
		expect(rows(memberSetup(unpinned, harnesses, reported))).toMatchObject({
			Model: 'Big → Default',
			Effort: change
		});
	}
	expect(memberSetup(session(settings), harnesses).facts.some((f) => f.next)).toBe(false);

	// The default is not known without the provider's offer.
	expect(
		rows(memberSetup(session({ permissionMode: 'sandboxed', runningSettings: {} })))
	).toMatchObject({ Permissions: 'Default → Sandbox' });

	// Only what was chosen changes, also where the session reported its defaults.
	const reported = { requested: {}, model: 'some/big', effort: 'high' };
	for (const [effort, name] of [
		['low', 'Low'],
		['high', 'High']
	])
		expect(
			rows(
				memberSetup(
					session({ agent: 'opencode', effort, runningSettings: {} }),
					harnesses,
					reported
				)
			)
		).toMatchObject({ Model: 'Big (default)', Effort: 'High (default) → ' + name });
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
	expect(
		setupDifference(of({ model: 'opus', effort: 'high', permissionMode: 'sandboxed' }), current)
	).toBe('Sandboxed');
});
