import { expect, it } from 'vitest';
import { signInStep } from './codex-login.ts';

const failedAt = '2026-12-23T09:00:00.000Z';
const before = Date.parse(failedAt) - 1;
const after = Date.parse(failedAt) + 1;

it('offers nothing for a turn that did not fail for want of a hardware key', () => {
	expect(signInStep(undefined, { status: 'waiting', id: 'a' })).toBeNull();
});

it.each([
	['nobody signed in yet', null, { step: 'sign-in' }],
	['a login is open', { status: 'waiting', id: 'a' }, { step: 'waiting', id: 'a' }],
	['signed in since', { status: 'succeeded', at: after }, { step: 'retry' }],
	['it failed again after signing in', { status: 'succeeded', at: before }, { step: 'sign-in' }],
	[
		'the login failed',
		{ status: 'failed', at: after, error: 'Denied' },
		{ step: 'sign-in', problem: 'Denied' }
	],
	[
		'an earlier login failed',
		{ status: 'failed', at: before, error: 'Denied' },
		{ step: 'sign-in' }
	]
] as const)('says what to do when %s', (_, login, step) => {
	expect(signInStep(failedAt, login)).toEqual(step);
});
