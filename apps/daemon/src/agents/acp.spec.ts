import { describe, expect, it } from 'vitest';
import { PassThrough } from 'node:stream';
import type { HostEvent } from '../host.ts';
import { connectAgent, turnUsage } from './acp.ts';

describe('turnUsage', () => {
	it("keeps ACP's standard counts and leaves out the wrapper's own", () => {
		expect(
			turnUsage({
				inputTokens: 8,
				outputTokens: 353,
				cachedReadTokens: 120465,
				cachedWriteTokens: 29504,
				thoughtTokens: 0,
				totalTokens: 150330,
				_meta: { quota: { model_usage: [] } }
			})
		).toEqual({
			usage: {
				inputTokens: 8,
				outputTokens: 353,
				cachedReadTokens: 120465,
				cachedWriteTokens: 29504,
				totalTokens: 150330
			}
		});
	});

	it('says nothing when nothing was reported', () => {
		expect(turnUsage(undefined)).toEqual({});
		expect(turnUsage(null)).toEqual({});
		expect(turnUsage({ totalTokens: 0, inputTokens: 0, outputTokens: 0 })).toEqual({});
	});
});

describe('what Codex is signed in with, said right before it fails', () => {
	const error = { code: -32000, message: 'Authentication required' };
	const status = {
		method: '_auth/status_update',
		params: { authStatus: { kind: 'api_key', label: 'OpenAI API key' } }
	};
	const update = (state: object) => ({
		method: 'session/update',
		params: { sessionId: 's', update: { sessionUpdate: 'state_update', ...state } }
	});
	const configOptions = [
		{
			configId: 'mode',
			category: 'mode',
			name: 'Mode',
			type: 'select',
			currentValue: 'agent-full-access',
			options: [{ value: 'agent-full-access', name: 'Full access' }]
		}
	];

	/** Why Codex failed, for a peer that says everything about one request in one piece. */
	async function failing(answers: (id: number, method: string) => object[]) {
		const stdin = new PassThrough();
		const stdout = new PassThrough();
		stdin.on('data', (chunk) => {
			for (const line of String(chunk).trim().split('\n')) {
				const { id, method } = JSON.parse(line);
				const said =
					method === 'initialize'
						? [
								{
									id,
									result: {
										protocolVersion: 2,
										info: { name: 'fixture', version: '1' },
										capabilities: {},
										authMethods: []
									}
								}
							]
						: answers(id, method);
				stdout.write(said.map((m) => JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n').join(''));
			}
		});
		return new Promise<string>((resolve) => {
			const emit = (event: HostEvent) => event.kind === 'turn.failed' && resolve(event.error);
			const options = {
				sessionId: 's',
				dir: '',
				cwd: '/',
				writableRoots: [],
				resumeId: null,
				api: null,
				settings: { permissionMode: 'full-access' as const },
				env: {}
			};
			const dialogue = connectAgent('codex', options, undefined, stdin, stdout, emit);
			dialogue
				.initialize()
				.then(() => dialogue.message({ prompt: 'Go' }))
				.catch((error: Error) => resolve(error.message));
		});
	}
	const opened = (id: number) => ({ id, result: { sessionId: 's', configOptions } });

	it.each<[string, (id: number, method: string) => object[]]>([
		['opening a session', (id) => [status, { id, error }]],
		[
			'a prompt',
			(id, method) => (method === 'session/new' ? [opened(id)] : [status, { id, error }])
		],
		[
			'a turn',
			(id, method) =>
				method === 'session/new'
					? [opened(id)]
					: [
							{ id, result: { messageId: 'm' } },
							update({ state: 'running' }),
							status,
							update({ state: 'idle', stopReason: 'error', error })
						]
		]
	])('counts when %s fails', async (_, answers) => {
		expect(await failing(answers)).toBe(
			"The model provider did not accept Codex's API key or credentials."
		);
	});
});
