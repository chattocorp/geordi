import { codexLoginNeeded } from '@geordi/protocol';
import { expect, it } from 'vitest';
import { signInStep } from './codex-login.ts';

const failedAt = '2026-12-23T09:00:00.000Z';
const before = Date.parse(failedAt) - 1;
const after = Date.parse(failedAt) + 1;

it('offers nothing for a turn that did not fail for want of a login', () => {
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
	for (const hardwareKey of [true, false])
		expect(signInStep({ at: failedAt, hardwareKey }, login)).toEqual({ ...step, hardwareKey });
});

const REFRESH = 'Your access token could not be refreshed';

it.each([
	'Authentication required',
	`${REFRESH} because your refresh token has expired. Please log out and sign in again.`,
	`${REFRESH} because your refresh token was already used. Please log out and sign in again.`,
	`${REFRESH} because your refresh token was revoked. Please log out and sign in again.`,
	`${REFRESH}. Please log out and sign in again.`,
	`${REFRESH} because you have since logged out or signed in to another account. Please sign in again.`,
	`Internal error: ${REFRESH}. Please log out and sign in again.`,
	'failed to load cloud requirements\n\nYou have been logged out. Please try again.',
	'workspace routing discovery unauthorized (401)'
])('knows that Codex needs a login from “%s”', (error) => {
	expect(codexLoginNeeded('codex', error)).toBe('login');
	expect(codexLoginNeeded('claude', error)).toBeNull();
	expect(codexLoginNeeded('opencode', error)).toBeNull();
});

it.each([
	'Authentication required: Sign-in did not complete',
	'MCP server linear: authentication required',
	"The model provider did not accept Codex's API key or credentials.",
	'Incorrect API key provided: sk-fake',
	'Usage limit reached',
	'unexpected status 403 Forbidden: You do not have access to this model',
	'Failed to refresh token: 503 Service Unavailable',
	'workspace routing discovery timed out',
	'Stopped',
	'Internal error'
])('does not take “%s” for a lost login', (error) => {
	expect(codexLoginNeeded('codex', error)).toBeNull();
});
