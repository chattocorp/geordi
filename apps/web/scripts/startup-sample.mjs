// One fresh process per sample. Only the driver supplies these isolated ports and data.
import assert from 'node:assert/strict';
import { subscribe } from 'node:diagnostics_channel';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';

const [directory, port, phase] = process.argv.slice(2);
assert(directory && port && phase && global.gc);
const host = '127.0.0.1';
Object.assign(process.env, {
	HOST: host,
	PORT: '0',
	GEORDI_DATA_DIR: directory,
	GEORDI_DAEMON_PORT: '0',
	GEORDI_LIVE_PORT: port
});

let replay;
subscribe('geordi.events.replayed', (event) => {
	if (event.name === 'workspaces') replay = event;
});

const { server } = await import('../build/index.js');
if (!server.listening) await once(server, 'listening');
const token = readFileSync(join(directory, 'live-token'), 'utf8').trim();
const socket = new WebSocket(`ws://${host}:${port}/?token=${token}`, { origin: `http://${host}` });
await once(socket, 'open');

async function follow(id, view, key) {
	socket.send(JSON.stringify({ follow: id, view, key }));
	for (;;) {
		const [data] = await once(socket, 'message');
		const message = JSON.parse(data);
		if (message.id !== id) continue;
		assert(message.value, message.error);
		return message.value;
	}
}

const nav = await follow(1, 'navigation');
const startup = performance.now();
assert.equal(nav.workspaces.length, 174);
assert.equal(nav.activeAgents.length, 3);
assert(replay, 'No workspace replay reported');

// A full replay schedules the first checkpoint. Include its memory peak but
// exclude the delayed save from time to the first sidebar.
const db = new DatabaseSync(join(directory, 'events.db'), { readOnly: true });
const size = db.prepare(
	"SELECT length(payload) AS bytes FROM checkpoints WHERE name = 'workspaces'"
);
if (phase === 'full') {
	while (!size.get()) await delay(100);
}
const checkpoint = size.get().bytes;
db.close();

for (let i = 0; i < 3; i++) {
	await delay(50);
	global.gc();
}
const { rss, heapUsed } = process.memoryUsage();
const peak = process.resourceUsage().maxRSS * 1024;
const start = performance.now();
const { transcript } = await follow(2, 'workspace', 'session-3');
const open = performance.now() - start;
assert.equal(transcript.at(-1).kind, 'turn');
assert.equal(transcript.filter((item) => item.kind === 'turn').length, phase === 'tail' ? 2 : 1);
assert.equal(transcript[1].output.length, 6600);
socket.terminate();
// Keep the result separate from the server's own stdout.
writeFileSync(3, JSON.stringify({ startup, rss, heapUsed, peak, checkpoint, open, replay }));
process.exit(0);
