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

// A finished pull request and the checkout on its branch are two rows, each with its own
// actions. Bind the command here because Archive and Dismiss share the same action ID.
export function finishedActions({ standing, continuation, dismiss, archiveTree }: FinishedWork) {
	const next: WorkspaceAction[] = continuation
		? [
				{
					...CARRY_ON,
					aside: !continuation.dirty,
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
