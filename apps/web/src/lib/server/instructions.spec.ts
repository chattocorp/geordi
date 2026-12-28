import { describe, expect, it } from 'vitest';
import { SCRATCHPAD_TOKEN } from '@geordi/protocol';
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
		expect(text).toContain('`wait_for_task`');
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
		expect(text).toContain('lead agent then takes the task');
		expect(text).toContain('in your own repository without a preset, choose its model');
	});

	it('uses the existing team for local work and delegates to other repositories', () => {
		const text = instructionsFor({ ...own, teamName: 'Coordinator' });
		expect(text).toContain('Answer them normally in your final message');
		expect(text).not.toContain('first progress update');
		expect(text).toContain('post_message to one existing teammate with worktree "own"');
		expect(text).toContain('Use start_agent only for another repository');
		expect(text).toContain('`start_agent`, `repository` set to its ID');
		expect(text).not.toContain('start the reviewer there');
	});

	it.each([
		{ ...own, teamName: 'Coordinator' },
		own,
		{ ...own, teamName: 'Developer', parent: { title: 'x' } }
	])('has an agent start work in another repository without asking: %o', (session) => {
		const request =
			'When your task needs a change there, you are explicitly asked to delegate it: start an agent in that repository yourself, without asking for permission first';
		const limit =
			'This does not permit you to merge, deploy or do anything else that needs the person’s decision';
		const reasons = 'never give Geordi’s own rules as the reason for a question';
		const text = instructionsFor(session);
		expect(text).toContain(`${request}. ${limit}`);
		expect(text).toContain(reasons);
		const leaf = instructionsFor({ ...session, mayDelegate: false });
		expect(leaf).not.toContain('explicitly asked to delegate');
		expect(leaf).not.toContain(reasons);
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

	it('keeps a workspace to one branch, and stacks further pull requests in workspaces of their own', () => {
		const text = instructionsFor(own);
		expect(text).toContain('Keep to this one branch');
		expect(text).toContain('start a new workspace with `start_agent`');
		const leaf = instructionsFor({ ...own, mayDelegate: false });
		expect(leaf).toContain('Keep to this one branch');
		expect(leaf).not.toContain('start_agent');
		const shared = instructionsFor({ ...own, sharesWorktree: true });
		expect(shared).not.toContain('Keep to this one branch');
		expect(shared).not.toContain('continue_workspace');
		expect(leaf).toContain('continue_workspace');
		expect(text).toContain('continue_workspace');
	});

	it('has the lead open further pull requests without asking the person', () => {
		const text = instructionsFor({ ...own, teamName: 'Coordinator' });
		expect(text).toContain('Keep to this one branch');
		expect(text).toContain('several pull requests open at once');
		expect(text).toContain('without asking the person or waiting for a merge');
		expect(instructionsFor(own)).not.toContain('several pull requests open at once');
	});

	it('offers a lead that may not start agents neither recruiting nor further worktrees', () => {
		const text = instructionsFor({ ...own, teamName: 'Coordinator', mayDelegate: false });
		expect(text).not.toContain('add_agent');
		expect(text).not.toContain('with worktree "own"');
		expect(text).toContain('You cannot start further agents from here');
	});

	it.each([
		{ sharesWorktree: false, mayDelegate: true },
		{ sharesWorktree: false, mayDelegate: false },
		{ sharesWorktree: true, mayDelegate: true },
		{ sharesWorktree: true, mayDelegate: false }
	])('has a teammate ask the lead for a separate checkout: %o', (session) => {
		const text = instructionsFor({
			...own,
			...session,
			teamName: 'Developer',
			parent: { title: 'x' }
		});
		expect(text).toContain('ask the lead for one with post_message');
		expect(text).not.toContain('with worktree "own"');
		expect(text.includes('Use start_agent only for another repository')).toBe(session.mayDelegate);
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

	it('has pictures from other agents reach the person before a question about them', () => {
		for (const lead of [own, { ...own, teamName: 'Ada' }]) {
			const text = instructionsFor(lead);
			expect(text).toContain('as unseen by the person');
			expect(text).toContain('A question form shows no pictures');
			const child = instructionsFor({ ...lead, parent: { title: 'x' } });
			expect(child).toContain('Markdown image with its absolute path');
			expect(child).not.toContain('as unseen by the person');
		}
	});

	it('has a team’s lead, and only the lead, keep updates after a report short', () => {
		const lead = { ...own, teamName: 'Ada' };
		const short = 'changes nothing for the person, reply in one line';
		expect(instructionsFor(lead)).toContain(short);
		expect(instructionsFor({ ...lead, parent: { title: 'x' } })).not.toContain(short);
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

	it('has issues linked by those who can', () => {
		expect(instructionsFor(own)).toContain('`link_issue`');
		expect(instructionsFor({ ...own, teamName: 'Ada', teamScratchpad: true })).toContain(
			'`link_issue`'
		);
		expect(instructionsFor({ ...own, teamScratchpad: true })).not.toContain('`link_issue`');
	});

	it('points a team at its one scratchpad, which the daemon names', () => {
		expect(instructionsFor(own)).toContain('`.context/scratchpad.md` is shared with the person');
		const team = instructionsFor({ ...own, teamName: 'Ada' });
		expect(team).toContain(`\`${SCRATCHPAD_TOKEN}\`, in the lead’s worktree`);
		expect(team).not.toContain('`.context/scratchpad.md`');
		expect(instructionsFor({ ...own, teamScratchpad: true })).toContain(
			`\`${SCRATCHPAD_TOKEN}\`, in the lead’s worktree`
		);
	});
});
