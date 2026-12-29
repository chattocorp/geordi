// Run from the repository root with pnpm benchmark:startup.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { EventStore } from '../src/lib/server/events/store.ts';

const runs = 5;
const scratch = resolve('.context');
mkdirSync(scratch, { recursive: true });
const directory = mkdtempSync(join(scratch, 'startup-'));
const path = join(directory, 'events.db');
const samples = [];

// A fixed sequence of test names and durations keeps the compressed size reproducible.
let seed = 1;
function log(bytes) {
	let text = '';
	while (text.length < bytes) {
		seed = (seed * 16807) % 2147483647;
		text += `PASS src/tests/case-${seed.toString(36)}.spec.ts (${seed % 500} ms)\n`;
	}
	return text.slice(0, bytes);
}

// The three running transcripts together hold about 34 MB. Reuse a set of
// smaller logs for finished work to keep fixture generation inexpensive.
const logs = Array.from({ length: 82 }, () => log(6600));
const archivedLogs = logs.map((text) => text.slice(0, 3600));

// Hold the sidebar and running work constant as the archive grows.
function session(index, tail = false) {
	const id = `session-${index}`;
	const events = [];
	const add = (type, data) =>
		events.push({ type: 'workspace.' + type, stream: 'workspace:' + id, data: { id, ...data } });
	const output = (event) => add('output', { event });
	if (!tail) add('created', { title: `Review ${index}`, agent: 'codex', repoId: 'sample' });
	add('message', { text: tail ? 'Check again' : 'Review the changes' });
	for (let i = 0; i < 82; i++) {
		const step = `${id}-${tail ? 'again' : 'first'}-${i}`;
		output({ kind: 'tool', id: step, name: 'shell', input: 'pnpm test' });
		output({
			kind: 'tool.result',
			id: step,
			output: index < 3 ? log(140_000) : index < 174 ? logs[i] : archivedLogs[i],
			isError: false
		});
		output({ kind: 'text', id: step, text: `Checked ${step}.` });
	}
	if (tail) {
		output({ kind: 'text', text: 'All checks finished.' });
		output({ kind: 'text', text: 'No further changes.' });
	}
	if (index >= 3) output({ kind: 'turn.completed' });
	if (index >= 174) add('archived', {});
	return events;
}

async function livePort() {
	if (process.env.GEORDI_PORT) return Number(process.env.GEORDI_PORT) + 3;
	const server = createServer();
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address();
	server.close();
	return port;
}

function measure(phase, events, port, after = 0) {
	const rows = [];
	for (let i = 0; i < (phase === 'full' ? 1 : runs); i++) {
		const result = spawnSync(
			process.execPath,
			[
				'--expose-gc',
				join(import.meta.dirname, 'startup-sample.mjs'),
				directory,
				String(port),
				phase
			],
			{
				env: { PATH: process.env.PATH },
				stdio: ['ignore', 'ignore', 'inherit', 'pipe'],
				timeout: 90_000,
				killSignal: 'SIGKILL'
			}
		);
		if (result.error) throw result.error;
		assert.equal(result.status, 0, 'Startup sample failed');
		const row = JSON.parse(result.output[3]);
		// The repo registration at sequence 1 belongs to a different projection.
		assert.equal(row.replay.after, after);
		assert.equal(row.replay.count, events - (after || 1));
		rows.push(row);
		samples.push({ events, phase, ...row });
	}
	const median = (key) =>
		rows.map((row) => row[key]).sort((a, b) => a - b)[Math.floor(rows.length / 2)];
	console.log(
		[
			events,
			phase,
			Math.round(median('startup')),
			...['rss', 'heapUsed', 'peak', 'checkpoint'].map((k) => (median(k) / 1e6).toFixed(1)),
			median('open').toFixed(1)
		].join('\t')
	);
}

try {
	const port = await livePort();
	console.log('Events\tReplay\tNav ms\tRSS MB\tHeap MB\tPeak MB\tCkpt MB\tOpen ms');
	let next = 0;
	let events = 0;
	for (const total of [200, 1000, 2600]) {
		const store = new EventStore(path);
		if (!next)
			events = store
				.append({
					type: 'repo.registered',
					stream: 'repo:sample',
					data: { id: 'sample', name: 'Sample', path: directory }
				})
				.at(-1).seq;
		while (next < total) events = store.append(session(next++)).at(-1).seq;
		store.close();
		const db = new DatabaseSync(path);
		db.exec('DELETE FROM checkpoints');
		db.close();
		measure('full', events, port);
		measure('cached', events, port, events);
	}
	const checkpoint = events;
	const store = new EventStore(path);
	for (let i = 3; i < 23; i++) events = store.append(session(i, true)).at(-1).seq;
	store.close();
	assert.equal(events - checkpoint, 5000);
	measure('tail', events, port, checkpoint);
	const report = join(scratch, 'startup-benchmark.json');
	writeFileSync(
		report,
		JSON.stringify(
			{
				node: process.version,
				platform: process.platform,
				arch: process.arch,
				cpu: cpus()[0]?.model,
				samples
			},
			null,
			2
		)
	);
	console.log(report);
} finally {
	rmSync(directory, { recursive: true, force: true });
}
