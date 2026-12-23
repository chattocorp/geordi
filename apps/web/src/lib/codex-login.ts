import type { CodexLogin } from '@geordi/protocol';

/**
 * Where the person stands with an agent that needs them to sign in to Codex again.
 * `hardwareKey`: whether it has to be with a hardware key.
 */
export type SignInStep = { hardwareKey: boolean } &
	/** To sign in, again if `problem` says why the last attempt failed. */
	(
		| { step: 'sign-in'; problem?: string }
		/** The login is open in the browser. `id` is for canceling it. */
		| { step: 'waiting'; id: string }
		/** Signed in since the turn failed: the agent can carry on. */
		| { step: 'retry' }
	);

/**
 * What to offer for a turn that failed for want of a login (a session's `needsCodexLogin`),
 * or `null` if it did not fail for that. A login that ended before the turn failed is not
 * about it: one that failed the same way after signing in needs signing in again.
 */
export function signInStep(
	needs: { at: string; hardwareKey: boolean } | undefined,
	login: CodexLogin | null | undefined
): SignInStep | null {
	if (!needs) return null;
	const { hardwareKey } = needs;
	if (login?.status === 'waiting') return { hardwareKey, step: 'waiting', id: login.id };
	if (!login || login.at < Date.parse(needs.at)) return { hardwareKey, step: 'sign-in' };
	return login.status === 'succeeded'
		? { hardwareKey, step: 'retry' }
		: { hardwareKey, step: 'sign-in', problem: login.error };
}
