import { describe, expect, it } from 'vitest';
import { instructionsFor } from './instructions.ts';

const own = { parent: null, sharesWorktree: false, mayDelegate: true, named: false };

describe('instructionsFor', () => {
	it('gives an agent in a workflow its step’s definition of done, and not to weaken it', () => {
		const text = instructionsFor({
			...own,
			workflow: {
				step: 1,
				steps: 3,
				title: 'Implement',
				checks: ['Tests pass (`pnpm test`)', 'Nothing uncommitted'],
				auto: true
			}
		});
		expect(text).toContain('step 1 of 3, “Implement”');
		expect(text).toContain('The step is done when: Tests pass (`pnpm test`); Nothing uncommitted.');
		expect(text).toContain('run the commands yourself before you end your turn');
		expect(text).toContain('Never weaken a check to make it pass');
		expect(text).toContain('don’t ask questions');
		// a step without checks says nothing of them
		const bare = instructionsFor({
			...own,
			workflow: { step: 2, steps: 3, title: 'Review', checks: [], auto: false }
		});
		expect(bare).not.toContain('The step is done when');
	});

	it('tells an agent where it is, and how to hand work on', () => {
		const text = instructionsFor(own);
		expect(text).toContain('inside Geordi');
		expect(text).toContain('fenced `sh` block');
		expect(text).toContain('new terminal in their workspace');
		expect(text).toContain('[Workspace title](/workspaces/<id>)');
		expect(text).toContain('a branch of its own');
		expect(text).toContain('`$GEORDI_BASE_REF`');
		expect(text).toContain('`start_agent`');
		expect(text).toContain('model and reasoning effort');
		expect(text).toContain('`configuration_reference`');
		expect(text).toContain('`$GEORDI_PORT`');
		expect(text).toContain('do as they ask');
		expect(text).not.toContain('never a default');
		expect(text).toContain('`name_workspace`');
		expect(text).not.toContain('reports to the agent');
	});

	it('tells an agent that an agent started who it works for', () => {
		const text = instructionsFor({ ...own, parent: { title: 'Speed up the tests' } });
		expect(text).toContain('reports to the agent of another workspace ("Speed up the tests")');
		// started without a name, it is to find one itself; with one, it keeps it
		expect(text).toContain('`name_workspace`');
		const named = instructionsFor({ ...own, parent: { title: 'x' }, named: true });
		expect(named).not.toContain('`name_workspace`');
	});

	it('asks for short replies where a person reads them, not where a parent agent does', () => {
		expect(instructionsFor(own)).toContain('Don’t repeat the summary');
		expect(instructionsFor({ ...own, parent: { title: 'x' } })).not.toContain(
			'Don’t repeat the summary'
		);
	});

	it('has an agent that an agent started ask that one, not the person', () => {
		const child = instructionsFor({ ...own, parent: { title: 'x' } });
		expect(child).toContain('Use your blocking question tool to ask the agent');
		expect(instructionsFor(own)).toContain('use your blocking question tool and wait');
		// whoever starts agents learns to answer them
		expect(instructionsFor(own)).toContain('use forward_question');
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
