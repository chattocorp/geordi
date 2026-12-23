import type { CodexLogin } from '@geordi/protocol';

/** Where the person stands with an agent that needs a Codex login made with a hardware key. */
export type SignInStep =
	/** To sign in, again if `problem` says why the last attempt failed. */
	| { step: 'sign-in'; problem?: string }
	/** The login is open in the browser. `id` is for canceling it. */
	| { step: 'waiting'; id: string }
	/** Signed in since the turn failed: the agent can carry on. */
	| { step: 'retry' };

/**
 * What to offer for a turn that failed at `failedAt` (a session's `needsHardwareKey`), or
 * `null` if it did not fail for that. A login that ended before the turn failed is not about
 * it: one that failed the same way after signing in needs signing in again.
 */
export function signInStep(
	failedAt: string | undefined,
	login: CodexLogin | null | undefined
): SignInStep | null {
	if (!failedAt) return null;
	if (login?.status === 'waiting') return { step: 'waiting', id: login.id };
	if (!login || login.at < Date.parse(failedAt)) return { step: 'sign-in' };
	return login.status === 'succeeded'
		? { step: 'retry' }
		: { step: 'sign-in', problem: login.error };
}
