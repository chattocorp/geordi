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
	attached: boolean;
	continuation?: { busy: boolean; dirty: boolean; run: Command };
	archive: Command;
	dismiss?: Command;
	archiveTree?: Command;
};

// Work combines the PR and checkout. Outline gives each its own actions.
// Bind the command here because Archive and Dismiss share the same action ID.
export function finishedActions({
	standing,
	attached,
	continuation,
	archive,
	dismiss,
	archiveTree
}: FinishedWork) {
	const neutral: WorkspaceStanding = { ...standing, tone: 'neutral' };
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
	function group(standing: WorkspaceStanding, actions: WorkspaceAction[], end?: Command) {
		return {
			standing,
			actions,
			run: (action: WorkspaceAction) => (action.id === 'continue' ? continuation?.run() : end?.())
		};
	}
	return {
		work: attached
			? group(standing, [...next, ARCHIVE], archive)
			: group(neutral, [DISMISS], archive),
		tree: group(standing, archiveTree ? [...next, ARCHIVE] : next, archiveTree),
		dismiss: group(neutral, dismiss ? [DISMISS] : [], dismiss)
	};
}
