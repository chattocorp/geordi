import { sessionQuestions } from './questions.ts';
import { randomUUID } from 'node:crypto';
import { Readable, Writable } from 'node:stream';
import {
	client,
	methods,
	ndJsonStream,
	PROTOCOL_VERSION,
	AvailableCommand,
	ContentBlock,
	IdleStateUpdate,
	PlanUpdateContent,
	StateUpdate,
	SessionUpdate
} from '@agentclientprotocol/sdk/experimental/v2/unstable';
import { codexLoginNeeded } from '@geordi/protocol';
import type {
	Agent,
	AgentCommand,
	BackgroundTask,
	ContextUsage,
	PermissionMode,
	TurnUsage
} from '@geordi/protocol';
import type { HostEvent, Said } from '../host.ts';
import { backgroundKey, BackgroundTasks } from './background-tasks.ts';
import { TerminalOutput } from './terminal-output.ts';
import { nativeSubagents } from './subagents.ts';
import { ToolInfos } from './tool-info.ts';
import { ToolDiffs } from './diffs.ts';
import { Compactions } from './compactions.ts';
import { promptSuggestion } from './suggestions.ts';
import { limitsIn } from './limits.ts';
import { API_SERVER, restrictedByDaemon, type SessionOptions } from './adapter.ts';

const ACP_MODES = {
	// Sandboxed is full access inside Geordi's own sandbox (`sandbox.ts`), which the host adds.
	claude: { auto: 'auto', sandboxed: 'bypassPermissions', 'full-access': 'bypassPermissions' },
	codex: { auto: 'agent', sandboxed: 'agent-full-access', 'full-access': 'agent-full-access' }
} satisfies Record<Exclude<Agent, 'opencode'>, Record<PermissionMode, string>>;

/**
 * What a turn used, as the state update that ends it says (`usage`, unstable in ACP).
 * ACP's standard counts only: the wrappers' own `_meta` (per model, quota) is left out.
 */
export function turnUsage(usage: IdleStateUpdate['usage']): { usage?: TurnUsage } {
	if (!usage?.totalTokens) return {};
	const {
		totalTokens,
		inputTokens,
		outputTokens,
		thoughtTokens,
		cachedReadTokens,
		cachedWriteTokens
	} = usage;
	return {
		usage: {
			totalTokens,
			inputTokens,
			outputTokens,
			...(thoughtTokens && { thoughtTokens }),
			...(cachedReadTokens && { cachedReadTokens }),
			...(cachedWriteTokens && { cachedWriteTokens })
		}
	};
}

/**
 * The agent's commands that make no sense from Geordi: signing out of the agent, handing the
 * session to another app, renaming it (Geordi titles workspaces itself), or changing what
 * Geordi sets for every message and shows (model, effort, settings). Commands that set a
 * session option (Codex's `/plan`) are left out for that reason too, and hidden ones (`__`).
 */
const UNOFFERED: Record<Agent, string[]> = {
	claude: ['remote-control', 'rename', 'model', 'effort', 'config'],
	codex: ['logout', 'rename'],
	opencode: []
};

/** The commands of a list that work when a message begins with them, as Geordi passes on. */
export function offeredCommands(provider: Agent, list: AvailableCommand[]): AgentCommand[] {
	return list.flatMap((command) => {
		if (
			!AvailableCommand.isCommand(command) ||
			command.name.startsWith('__') ||
			UNOFFERED[provider].includes(command.name)
		)
			return [];
		const action = (command._meta?.jetbrains as { air?: { commandAction?: { kind?: unknown } } })
			?.air?.commandAction;
		if (action?.kind === 'setConfigOption') return [];
		const hint = command.input && 'hint' in command.input ? command.input.hint : undefined;
		return [
			{
				name: command.name,
				...(command.description && { description: command.description }),
				...(typeof hint === 'string' && hint && { hint })
			}
		];
	});
}

/** Codex's wrapper tells what Codex is signed in with. Only the kind is read: never the account. */
const AUTH_STATUS = '_auth/status_update';

/**
 * How Codex's failure is told, in regard to its login (FDR-030). The wrapper says
 * “Authentication required” when any model provider refuses Codex, but signing in to ChatGPT
 * mends only a login to it: a key of the person's own is told apart by `signedInWith`. When
 * a session does not open, the reason can be in `data` alone. That may hold anything, so it
 * is only recognised, and never passed on.
 */
function codexFailure(message: string, data: unknown, signedInWith: string | undefined) {
	const nested =
		typeof data === 'string' ? data : (data as { details?: unknown } | null | undefined)?.details;
	const lost = [message, nested].some(
		(said) => typeof said === 'string' && codexLoginNeeded('codex', said) === 'login'
	);
	if (!lost) return message;
	return signedInWith && ['api_key', 'gateway', 'external'].includes(signedInWith)
		? "The model provider did not accept Codex's API key or credentials."
		: 'Authentication required';
}

/** The host owns this connection across daemon and forge restarts. */
export function connectAgent(
	provider: Exclude<Agent, 'opencode'>,
	options: SessionOptions,
	token: string | undefined,
	stdin: Writable,
	stdout: Readable,
	emit: (event: HostEvent) => void
) {
	let id = '';
	let signedInWith: string | undefined;
	const failure = (message: string, data?: unknown) =>
		provider === 'codex' ? codexFailure(message, data, signedInWith) : message;
	/** A request that failed, with its reason in the words `failure` has for it. */
	async function refused(error: unknown): Promise<never> {
		if (provider !== 'codex' || !(error instanceof Error)) throw error;
		// A reply settles before the notifications read with it are handled, though they came
		// first: what Codex is signed in with may be among them.
		await new Promise(setImmediate);
		const message = failure(error.message, 'data' in error ? error.data : undefined);
		throw message === error.message ? error : new Error(message);
	}
	let running = false;
	let tasks: BackgroundTask[] = [];
	const publishTasks = () => emit({ kind: 'background', tasks });
	const background = new BackgroundTasks(provider, (snapshot) => {
		const previousTasks = new Map(tasks.map((task) => [backgroundKey(provider, task), task]));
		tasks = snapshot.map((task) => {
			const previous = previousTasks.get(backgroundKey(provider, task));
			if (previous)
				return {
					...task,
					stopId: previous.stopId,
					stopping: previous.stopping,
					stopError: previous.stopError
				};
			return { ...task, stopId: randomUUID() };
		});
		publishTasks();
	});
	let steering = false;
	/** What the agent said in this turn, by message ID. */
	const messages = new Map<string, string>();
	/** The messages with text not passed on yet. */
	const unsaid = new Set<string>();
	// ACP tool IDs belong to the session. A command can span several foreground turns.
	const tools = new Map<string, 'open' | 'closed'>();
	const toolInfos = new ToolInfos();
	// Codex uses the tool call ID for its ACP terminal. Keep only a transcript-sized prefix.
	const terminalOutput = new TerminalOutput();
	const diffs = new ToolDiffs();
	const compactions = new Compactions();
	const questions = sessionQuestions(provider, () => id, emit);
	let cost: ContextUsage['cost'];
	/** The commands last passed on, to pass them on again only when they change. */
	let commands: string | undefined;
	function offer(list: AvailableCommand[] | null | undefined) {
		if (!list) return;
		const offered = offeredCommands(provider, list);
		const said = JSON.stringify(offered);
		if (said === commands) return;
		commands = said;
		emit({ kind: 'commands', commands: offered });
	}

	function flush() {
		for (const id of unsaid) {
			const text = messages.get(id);
			if (text) emit({ kind: 'text', id, text });
		}
		unsaid.clear();
	}
	/** A message can go on after a flush (Codex starts tools while it writes): keep all of it. */
	function say(id: string, text: string) {
		if (messages.get(id) === text) return;
		messages.set(id, text);
		unsaid.add(id);
	}
	function update(u: SessionUpdate) {
		if (terminalOutput.receive(u)) return;
		// what the agent said before it compacts comes first
		if (
			compactions.receive(u, (event) => {
				flush();
				emit(event);
			})
		)
			return;
		// Before the switch: the same update may carry other news (a title) for a case below.
		const suggestion = promptSuggestion(u);
		if (suggestion !== undefined) emit({ kind: 'suggestion', text: suggestion });
		switch (true) {
			case SessionUpdate.isStateUpdate(u):
				if (u.state === 'running' || u.state === 'requires_action') {
					if (!running) emit({ kind: 'turn.started' });
					running = true;
				} else if (StateUpdate.isIdle(u) && running) {
					flush();
					messages.clear();
					running = false;
					terminalOutput.retainOpen(tools);
					questions.cancel();
					const usage = turnUsage(u.usage);
					if (u.stopReason && u.stopReason !== 'end_turn')
						emit({
							kind: 'turn.failed',
							error:
								u.stopReason === 'cancelled'
									? 'Stopped'
									: failure(
											(IdleStateUpdate.isError(u) ? u.error?.message : undefined) ??
												String(u.stopReason)
										),
							...usage
						});
					else emit({ kind: 'turn.completed', ...usage });
				}
				break;
			case SessionUpdate.isAgentMessageChunk(u):
				if (ContentBlock.isText(u.content))
					say(u.messageId, (messages.get(u.messageId) ?? '') + u.content.text);
				break;
			case SessionUpdate.isAgentMessage(u):
				if (u.content)
					say(
						u.messageId,
						u.content.flatMap((c) => (ContentBlock.isText(c) ? [c.text] : [])).join('')
					);
				break;
			case SessionUpdate.isPlanUpdate(u): {
				const plan = u.plan;
				flush();
				if (PlanUpdateContent.isItems(plan)) {
					const entries = plan.entries.map(({ content, status }) => ({ content, status }));
					emit({
						kind: 'plan',
						id: plan.planId,
						plan: entries.length ? { type: 'items', entries } : null
					});
				} else if (
					plan.type === 'markdown' &&
					'content' in plan &&
					typeof plan.content === 'string'
				) {
					emit({
						kind: 'plan',
						id: plan.planId,
						plan: { type: 'markdown', content: plan.content }
					});
				}
				break;
			}
			// How full the context is, after every model step. Claude says what the session has
			// cost so far, but not every time: what it said last stands until it says more.
			case SessionUpdate.isUsageUpdate(u): {
				if (u.cost) cost = { amount: u.cost.amount, currency: u.cost.currency };
				emit({ kind: 'usage', usage: { used: u.used, size: u.size, ...(cost && { cost }) } });
				// and, now and then, how much of the subscription's usage limits is used
				const limits = limitsIn(u._meta);
				if (limits) emit({ kind: 'limits', limits, at: Date.now() });
				break;
			}
			case SessionUpdate.isAvailableCommandsUpdate(u):
				offer(u.availableCommands);
				break;
			// The pinned wrappers use this extension to withdraw one checklist.
			case u.sessionUpdate === 'plan_removed' && 'planId' in u && typeof u.planId === 'string':
				emit({ kind: 'plan', id: u.planId, plan: null });
				break;
			case SessionUpdate.isToolCallUpdate(u): {
				if (tools.get(u.toolCallId) === 'closed') break;
				diffs.receive(u);
				const output = terminalOutput.toolResult(provider, u);
				const { input = '', ...info } = toolInfos.news(u, output !== undefined);
				if (!tools.has(u.toolCallId)) {
					// Only a new tool adds a transcript row. Earlier tools can finish mid-reply.
					flush();
					tools.set(u.toolCallId, 'open');
					emit({
						kind: 'tool',
						id: u.toolCallId,
						name: u.name ?? u.title ?? 'Tool',
						input,
						...info
					});
				} else if (input || Object.keys(info).length) {
					emit({ kind: 'tool.update', id: u.toolCallId, ...(input && { input }), ...info });
				}
				if (output !== undefined) {
					tools.set(u.toolCallId, 'closed');
					toolInfos.delete(u.toolCallId);
					const diff = diffs.take(u);
					if (u.status !== 'cancelled')
						emit({
							kind: 'tool.result',
							id: u.toolCallId,
							output,
							isError: u.status === 'failed',
							...(diff && { diff })
						});
				}
				break;
			}
			// What the agent calls its session; the forge decides whether it names the workspace.
			case SessionUpdate.isSessionInfoUpdate(u) && !!u.title?.trim():
				emit({ kind: 'title', title: u.title! });
				break;
		}
	}
	const children = nativeSubagents(provider, emit);
	const connection = client({ name: 'Geordi' })
		.onNotification(methods.client.session.update, ({ params }) => {
			if (!id) return;
			const root = params.sessionId === id;
			background.receive(root ? undefined : params.sessionId, params.update);
			if (SessionUpdate.isSubagentUpdate(params.update) && root) flush();
			if (!children.receive(id, params.sessionId, params.update) && root) update(params.update);
		})
		.onNotification(
			AUTH_STATUS,
			(params) => (params as { authStatus?: { kind?: string } } | undefined)?.authStatus?.kind,
			({ params: kind }) => void (signedInWith = kind)
		)
		.onRequest(methods.client.session.requestPermission, ({ params, signal }) => {
			const deny = params.options.find((option) => option.kind === 'reject_once');
			if (params.sessionId === id && !signal.aborted && deny)
				return { outcome: { outcome: 'selected', optionId: deny.optionId } };
			return { outcome: { outcome: 'cancelled' } };
		})
		.onRequest(methods.client.elicitation.create, questions.request)
		.connect(
			ndJsonStream(
				Writable.toWeb(stdin) as WritableStream<Uint8Array>,
				Readable.toWeb(stdout) as ReadableStream<Uint8Array>
			)
		);
	const { agent } = connection;
	async function initialize() {
		const info = await agent.request(methods.agent.initialize, {
			protocolVersion: PROTOCOL_VERSION,
			info: { name: 'Geordi', version: '1' },
			capabilities: {
				elicitation: { form: {} },
				session: { promptSuggestions: {} },
				// Both wrappers suggest what to say next only to a client that declares AIR's
				// `_meta` (see `suggestions.ts`). For Claude it changes nothing else Geordi reads.
				_meta: {
					jetbrains: {
						air: { version: 1, capabilities: provider === 'codex' ? ['asyncTasks'] : [] }
					}
				}
			}
		});
		if (info.protocolVersion !== PROTOCOL_VERSION) throw new Error('This wrapper requires ACP v2');
		steering = (info._meta?.steering as { supported?: boolean } | undefined)?.supported === true;
		const selected = options.settings.permissionMode;
		// An old installation may have restricted this session at the daemon level.
		// Require an explicit workspace choice before replacing that policy.
		if (selected === undefined && restrictedByDaemon(provider))
			throw new Error(
				'Choose a permission mode in this workspace to replace the daemon permission setting.'
			);
		const mode = ACP_MODES[provider][selected ?? 'full-access'];
		if (typeof mode !== 'string') throw new Error('Unknown workspace permission mode: ' + selected);
		const setup = {
			cwd: options.cwd,
			// Auto mode lets Codex write Git's folders, and both the scratchpad a team shares.
			...(selected === 'auto' && {
				additionalDirectories: [
					...(provider === 'codex' ? options.writableRoots : []),
					...(options.scratchpad ? [options.scratchpad] : [])
				]
			}),
			// Claude Code's own sandbox can't start inside Geordi's (FDR-017): every command
			// would fail. Geordi's keeps it out of private places instead.
			...(provider === 'claude' &&
				selected === 'sandboxed' && {
					_meta: { claudeCode: { options: { sandbox: { enabled: false } } } }
				}),
			mcpServers:
				provider === 'claude' && options.api && token
					? [
							{
								type: 'http' as const,
								name: API_SERVER,
								url: options.api.url,
								headers: [{ name: 'Authorization', value: 'Bearer ' + token }]
							}
						]
					: [],
			...(options.instructions && {
				systemPrompt: {
					mode: 'append' as const,
					content: [{ type: 'text' as const, text: options.instructions }]
				}
			})
		};
		const resumed = options.resumeId
			? await agent
					.request(methods.agent.session.resume, { ...setup, sessionId: options.resumeId })
					.catch((err: unknown) => {
						// The CLI saves a session once a message is in it: one stopped before that
						// was never saved, and can't be resumed. Nothing is lost by starting anew.
						if (isNotFound(err)) return null;
						throw err;
					})
			: null;
		const session = resumed ?? (await agent.request(methods.agent.session.new, setup));
		id = resumed ? options.resumeId! : 'sessionId' in session ? String(session.sessionId) : '';
		if (!id) throw new Error('Missing ACP session ID');
		offer(session.availableCommands);
		let config = session.configOptions ?? [];
		for (const [category, value] of [
			['model', options.settings.model],
			['thought_level', options.settings.effort],
			// Claude determines Auto availability from the selected model.
			['mode', mode]
		]) {
			if (!value) continue;
			const opt = config.find((o) => o.category === category);
			if (!opt) throw new Error('Wrapper does not offer ' + category);
			if (opt.type === 'select' && opt.currentValue === value) continue;
			const result = await agent.request(methods.agent.session.setConfigOption, {
				sessionId: id,
				configId: opt.configId,
				type: 'id',
				value
			});
			config = result.configOptions;
		}
		const applied = config.find((option) => option.category === 'mode');
		if (applied?.type !== 'select' || applied.currentValue !== mode)
			throw new Error('The agent could not apply permission mode ' + mode);
		emit({ kind: 'resume', id });
	}
	return {
		initialize: () => initialize().catch(refused),
		async message({ prompt: text, images = [] }: Said) {
			const pictures: ContentBlock[] = images.map((i) => ({
				type: 'image',
				mimeType: i.mediaType,
				data: i.data
			}));
			const prompt: ContentBlock[] = text ? [{ type: 'text', text }, ...pictures] : pictures;
			if (running && steering) {
				const r = await agent
					.request<{ outcome: string }>('_session/steering', {
						sessionId: id,
						prompt,
						_meta: { steering: { idleBehavior: 'promptRequired' } }
					})
					.catch(refused);
				if (r.outcome === 'startedNewTurn') return;
				if (r.outcome === 'promptRequired') {
					await agent
						.request(methods.agent.session.prompt, { sessionId: id, prompt })
						.catch(refused);
					return;
				}
				if (r.outcome !== 'injected') throw new Error('Steering failed: ' + r.outcome);
			} else {
				// Claude accepts a new prompt on the live stream.
				await agent.request(methods.agent.session.prompt, { sessionId: id, prompt }).catch(refused);
			}
		},
		async stopTask(stopId: string) {
			const task = tasks.find((t) => t.stopId === stopId);
			if (!task || task.stopping) return;
			task.stopping = true;
			delete task.stopError;
			publishTasks();
			const sessionId = task.session ?? id;
			try {
				if (task.type === 'subagent') {
					await agent.notify(methods.agent.session.cancel, { sessionId: task.id });
				} else if (provider === 'codex') {
					const result = await agent.request<{ stopped: boolean }>('_session/async_task/stop', {
						sessionId,
						asyncTaskId: task.id
					});
					if (!result.stopped) throw new Error('The agent could not stop this task.');
				} else if (task.type === 'terminal') {
					await agent.request(methods.agent.terminal.cancel, { sessionId, terminalId: task.id });
				} else {
					await agent.request(methods.agent.toolCall.cancel, { sessionId, toolCallId: task.id });
				}
			} catch (error) {
				const current = tasks.find((t) => t.stopId === stopId);
				if (current) {
					current.stopError = error instanceof Error ? error.message : 'Could not stop this task.';
				}
			} finally {
				const current = tasks.find((t) => t.stopId === stopId);
				if (current) {
					delete current.stopping;
					publishTasks();
				}
			}
		},
		interrupt: () => agent.notify(methods.agent.session.cancel, { sessionId: id }),
		answer: questions.answer,
		busy: () => background.busy() || running,
		close: () => connection.close()
	};
}

/** ACP's answer for a session the agent does not know. */
const isNotFound = (err: unknown) =>
	typeof err === 'object' && err !== null && 'code' in err && err.code === -32002;
