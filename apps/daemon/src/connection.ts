import { readFileSync } from 'node:fs';
import { PROTOCOL_VERSION, type DaemonMessage, type ForgeMessage } from '@geordi/protocol';
import { createNonce, prove, verify } from '@geordi/protocol/auth';
import { eventDelivery } from './event-delivery.ts';
import { requestChannel } from './requests.ts';
import type { Session } from './session.ts';

type Hello = Extract<DaemonMessage, { type: 'hello' }>;
type Welcome = Extract<ForgeMessage, { type: 'welcome' }>;
type ConnectionHandlers = {
	sessions: ReadonlyMap<string, Pick<Session, 'read' | 'working' | 'live' | 'over'>>;
	beginning: ReadonlyMap<string, unknown>;
	snapshot: () => Pick<Hello, 'terminals' | 'ended' | 'skippedSetups' | 'harnesses'>;
	welcome: (message: Welcome) => void;
	answer: Parameters<typeof requestChannel>[0];
	handle: (message: ForgeMessage) => Promise<void>;
};

/** The forge's shared secret. Read on every connect: the forge creates it on first start. */
function readToken(tokenFile: string): string | null {
	if (process.env.GEORDI_DAEMON_TOKEN) return process.env.GEORDI_DAEMON_TOKEN;
	try {
		return readFileSync(tokenFile, 'utf8').trim();
	} catch {
		return null;
	}
}

/** Delivery state belongs to the daemon. Authentication and pending removals belong to one socket. */
export function createConnection(forgeUrl: URL, daemonId: string, tokenFile: string) {
	/** The current connection, set only once the forge has proven it knows the token. */
	let socket: WebSocket | null = null;
	/** Messages produced while disconnected; sent once the next connection is authenticated. */
	const outbox: DaemonMessage[] = [];

	function send(message: DaemonMessage) {
		if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
		else outbox.push(message);
	}

	const { emitFor, acknowledge } = eventDelivery(send, sendLive);

	/**
	 * Whether the forge is there to be told things. Sessions are only followed while it is: what
	 * they write waits in their files, which survive us, rather than in the outbox, which doesn't.
	 */
	const connected = () => socket?.readyState === WebSocket.OPEN;

	/**
	 * For messages that only matter to a forge that is listening right now: terminal output
	 * (kept in the terminal's scrollback), exits (reported with the next `hello`) and file
	 * changes (the forge asks afresh when it is back).
	 */
	function sendLive(message: DaemonMessage) {
		if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
	}

	function connect({ sessions, beginning, snapshot, welcome, answer, handle }: ConnectionHandlers) {
		/**
		 * The workspaces whose agent the forge takes to be at work, and must not give up: those at
		 * work as far as it was told, those about to start, and those with events waiting in the
		 * outbox. Leaving the latter out would have the forge give them up as lost, a moment before
		 * their ending arrives.
		 */
		const unreported = () => [
			...new Set([
				...[...sessions].flatMap(([id, session]) => (session.working() ? [id] : [])),
				...beginning.keys(),
				...outbox.flatMap((m) => (m.type === 'workspace.event' ? [m.workspaceId] : []))
			])
		];

		async function dispatch(message: ForgeMessage, requests: ReturnType<typeof requestChannel>) {
			switch (message.type) {
				case 'workspace.ack': {
					acknowledge(message.workspaceId, message.cursor, sessions.get(message.workspaceId)?.read);
					return;
				}
				case 'cancelRemoval':
				case 'request':
					return requests.handle(message);

				default:
					return handle(message);
			}
		}

		function attempt(delay = 500) {
			// never long: until we are connected, nobody can start an agent
			const retry = () => setTimeout(() => attempt(Math.min(delay * 2, 2000)), delay);

			const token = readToken(tokenFile);
			if (!token) {
				console.log(`waiting for the forge's token in ${tokenFile}`);
				return retry();
			}

			const requests = requestChannel(answer, send);
			const ws = new WebSocket(forgeUrl);
			const nonce = createNonce();

			ws.onmessage = (event) => {
				let message: ForgeMessage;
				try {
					message = JSON.parse(String(event.data));
				} catch {
					return ws.close(4000, 'Invalid JSON');
				}

				if (socket === ws)
					return dispatch(message, requests).catch((error) =>
						console.error('could not handle', message.type, error)
					);

				// Handshake (see @geordi/protocol/auth): answer the challenge, then verify the forge.
				if (message.type === 'challenge') {
					const hello: DaemonMessage = {
						type: 'hello',
						protocol: PROTOCOL_VERSION,
						daemonId,
						nonce,
						proof: prove(token, 'daemon', message.nonce),
						running: unreported(),
						sessions: [...sessions.keys()],
						...snapshot()
					};
					ws.send(JSON.stringify(hello));
				} else if (message.type === 'welcome' && verify(token, 'forge', nonce, message.proof)) {
					console.log(`connected to ${forgeUrl}`);
					socket = ws;
					welcome(message);
					for (const [workspaceId, session] of sessions) {
						if (session.over()) continue;
						const live = session.live();
						if (Object.keys(live).length) sendLive({ type: 'workspace.live', workspaceId, live });
					}
					delay = 500;
					for (const queued of outbox.splice(0)) ws.send(JSON.stringify(queued));
				} else {
					console.error('the forge failed to authenticate; disconnecting');
					ws.close(4001, 'Unauthorized');
				}
			};

			ws.onclose = (event) => {
				requests.disconnect();
				if (socket === ws) console.log('disconnected; reconnecting');
				else if (event.reason) console.log(`connection refused: ${event.reason}`);
				// Agents and terminals keep running: the forge picks them up again when it is back.
				if (socket === ws) socket = null;
				retry();
			};
		}

		attempt();
	}
	return { sendLive, emitFor, connected, connect };
}
