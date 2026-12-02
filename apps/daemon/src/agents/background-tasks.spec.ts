import { expect, it, vi } from 'vitest';
import { BackgroundTasks } from './background-tasks.ts';

it('keeps terminal references local to their session and reads mirrored child snapshots', () => {
	const emit = vi.fn();
	const background = new BackgroundTasks('claude', emit);
	const state = {
		state: 'running' as const,
		background: [{ type: 'terminal' as const, terminalId: 'term' }]
	};
	background.receive(undefined, {
		sessionUpdate: 'terminal_update',
		terminalId: 'term',
		command: 'root command'
	});
	background.receive(undefined, { sessionUpdate: 'subagent_update', sessionId: 'child', state });
	background.receive('child', {
		sessionUpdate: 'terminal_update',
		terminalId: 'term',
		command: 'child command'
	});
	background.receive('child', {
		sessionUpdate: 'tool_call_update',
		toolCallId: 'call',
		content: [{ type: 'terminal', terminalId: 'term' }]
	});
	expect(emit).toHaveBeenLastCalledWith([
		{ type: 'terminal', id: 'term', session: 'child', label: 'child command', toolCallId: 'call' }
	]);
	background.receive('child', { sessionUpdate: 'state_update', state: 'idle' });
	expect(emit).toHaveBeenLastCalledWith([]);
	expect(background.busy()).toBe(true);
	background.receive('child', { sessionUpdate: 'state_update', state: 'idle', background: [] });
	expect(background.busy()).toBe(false);
});

it('merges Codex execution reports within one session and keeps independent lifetimes', () => {
	const emit = vi.fn();
	const background = new BackgroundTasks('codex', emit);
	const spawn = (id: string) => ({
		sessionUpdate: '_async_task_spawned' as const,
		asyncTaskId: id,
		toolCallId: id,
		name: 'preview'
	});
	background.receive(undefined, spawn('one'));
	background.receive(undefined, spawn('two'));
	background.receive('child', spawn('one'));
	background.receive(undefined, {
		sessionUpdate: 'state_update',
		state: 'idle',
		background: [
			{ type: 'terminal', terminalId: 'one' },
			{ type: 'subagent', sessionId: 'one' }
		]
	});
	const terminal = { type: 'terminal', id: 'one', label: 'preview', toolCallId: 'one' };
	const sibling = { type: 'tool_call', id: 'two', label: 'preview', toolCallId: 'two' };
	const child = {
		type: 'tool_call',
		id: 'one',
		label: 'preview',
		toolCallId: 'one',
		session: 'child'
	};
	expect(emit).toHaveBeenLastCalledWith([
		terminal,
		{ type: 'subagent', id: 'one' },
		sibling,
		child
	]);
	background.receive(undefined, {
		sessionUpdate: '_async_task_state_update',
		asyncTaskId: 'one',
		state: 'completed'
	});
	expect(emit).toHaveBeenLastCalledWith([
		{ type: 'terminal', id: 'one' },
		{ type: 'subagent', id: 'one' },
		sibling,
		child
	]);
	background.receive(undefined, { sessionUpdate: 'state_update', state: 'idle', background: [] });
	expect(emit).toHaveBeenLastCalledWith([sibling, child]);
});
