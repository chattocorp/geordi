import { describe, expect, it } from 'vitest';
import { instructionsFor } from './instructions.ts';

const own = { parent: null, sharesWorktree: false, mayDelegate: true, named: false };

describe('instructionsFor', () => {
	it('tells an agent where it is, and how to hand work on', () => {
		const text = instructionsFor(own);
		expect(text).toContain('inside Geordi');
		expect(text).toContain('fenced `sh` block');
		expect(text).toContain('new terminal in their workspace');
		expect(text).toContain('[Workspace title](/workspaces/<id>)');
		expect(text).toContain('a branch of its own');
		expect(text).toContain('`start_agent`');
		expect(text).toContain('model and reasoning effort');
		expect(text).toContain('`configuration_reference`');
		expect(text).toContain('`list_tasks`');
		expect(text).toContain('`run_task`');
		expect(text).toContain('`stop_task`');
		expect(text).toContain('`$GEORDI_PORT`');
		expect(text).toContain('do as they ask');
		expect(text).not.toContain('never a default');
		expect(text).toContain('`name_workspace`');
		expect(text).not.toContain('reports to the agent');
	});

	it('keeps code reviews, including delegated reviews, in the worktree under review', () => {
		const text = instructionsFor(own);
		expect(text).toContain('in its own worktree, even when everything is committed');
		expect(text).toContain('start the reviewer there');
		expect(text).toContain('`start_agent` with `worktree: "shared"`');
		expect(text).toContain('`workspace` set to the ID of one you supervise');
		expect(instructionsFor({ ...own, mayDelegate: false })).toContain(
			'Review a workspace’s code in its own worktree'
		);
	});

	it('requires a Geordi subworkspace for a pull request in another known repository', () => {
		const text = instructionsFor(own);
		expect(text).toContain('listed by `list_repositories`');
		expect(text).toContain(
			'must be made from a Geordi subworkspace in that repository, from the start'
		);
		expect(text).toContain('`start_agent`, `repository` set to its ID');
		expect(text).toContain('`worktree` set to `own`');
		expect(text).toContain('link to it in your reply');
	});

	it('routes a blocked cross-repository handoff to the supervisor or the person', () => {
		const blocked = { ...own, mayDelegate: false };
		expect(instructionsFor(blocked)).toContain(
			'ask the person you work for to arrange a workspace in the target repository first'
		);
		expect(instructionsFor({ ...blocked, parent: { title: 'x' } })).toContain(
			'ask your supervisor to arrange a workspace in the target repository'
		);
	});

	it('lets an agent switch branches, which Geordi follows, and suggests stacking in subworkspaces', () => {
		const text = instructionsFor(own);
		expect(text).toContain('Work on this one branch where you can');
		expect(text).toContain('you may switch to another branch for each: Geordi follows');
		expect(text).not.toContain('switching to another is not');
		expect(text).toContain('stack it in a workspace of its own: start one with `start_agent`');
		expect(text).toContain('`base` set to this workspace’s branch');
		const leaf = instructionsFor({ ...own, mayDelegate: false });
		expect(leaf).toContain('Geordi follows');
		expect(leaf).not.toContain('stack it in a workspace');
		const shared = instructionsFor({ ...own, sharesWorktree: true });
		expect(shared).not.toContain('Work on this one branch');
	});

	it('tells an agent that an agent started who it works for', () => {
		const text = instructionsFor({ ...own, parent: { title: 'Speed up the tests' } });
		expect(text).toContain('reports to the agent of another workspace ("Speed up the tests")');
		// started without a name, it is to find one itself; with one, it keeps it
		expect(text).toContain('`name_workspace`');
		const named = instructionsFor({ ...own, parent: { title: 'x' }, named: true });
		expect(named).not.toContain('`name_workspace`');
	});

	it('has an agent that an agent started ask that one, not the person', () => {
		const child = instructionsFor({ ...own, parent: { title: 'x' } });
		expect(child).toContain('Use your blocking question tool to ask the agent');
		expect(instructionsFor(own)).toContain('use your blocking question tool and wait');
		// whoever starts agents learns to answer them, and to keep their reports in their place
		expect(instructionsFor(own)).toContain('use forward_question');
		expect(instructionsFor(own)).toContain('The person comes first');
	});

	it('says so when the directory is shared, and when there is no delegating', () => {
		const text = instructionsFor({
			parent: { title: 'x' },
			sharesWorktree: true,
			mayDelegate: false,
			named: true
		});
		expect(text).toContain('sees and changes the same files');
		expect(text).toContain('cannot start further agents');
		expect(text).not.toContain('`start_agent`');
	});
});
