import {
	ARCHIVE,
	CARRY_ON,
	DISMISS,
	type WorkspaceAction,
	type WorkspaceStanding
} from '@geordi/ui/actions';

type Command = () => Promise<unknown>;
export type FinishedWork = {
	standing: WorkspaceStanding;
	continuation?: { busy: boolean; dirty: boolean; run: Command };
	dismiss?: Command;
	archiveTree?: Command;
};

// A finished pull request is on the row of the checkout still on its branch, or on its own
// under Done. Bind the command here because Archive and Dismiss share the same action ID.
export function finishedActions({ standing, continuation, dismiss, archiveTree }: FinishedWork) {
	const next: WorkspaceAction[] = continuation
		? [
				{
					...CARRY_ON,
					// The lead's checkout has no Archive: Continue is all there is to do.
					aside: !continuation.dirty && !!archiveTree,
					unavailable: continuation.busy
						? 'Continue once all agents in this checkout are idle'
						: undefined
				}
			]
		: [];
	return {
		tree: {
			standing,
			actions: archiveTree ? [...next, ARCHIVE] : next,
			run: (action: WorkspaceAction) =>
				action.id === 'continue' ? continuation?.run() : archiveTree?.()
		},
		pull: {
			standing: { ...standing, tone: 'neutral' as const },
			actions: dismiss ? [DISMISS] : [],
			run: () => dismiss?.()
		}
	};
}
