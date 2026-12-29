import { promisify } from 'node:util';
import { constants, zstdCompress, zstdDecompressSync } from 'node:zlib';
import type { DatabaseSync } from 'node:sqlite';
import { deserialize, serialize } from 'node:v8';

export const CHECKPOINT_SCHEMA = `
	CREATE TABLE IF NOT EXISTS checkpoints (
		name TEXT PRIMARY KEY,
		version INTEGER NOT NULL,
		payload BLOB NOT NULL
	);
	-- Also invalidate on a purge by a previous version of the forge.
	CREATE TRIGGER IF NOT EXISTS invalidate_checkpoints AFTER DELETE ON events
	BEGIN DELETE FROM checkpoints; END;
`;

const compress = promisify(zstdCompress);

export type Checkpoint = {
	after: number;
	advance: (seq: number) => void;
	stop: () => void;
};

/** A disposable cache of one reducer and all its indexes (ADR-021). */
export function checkpoint<S>(db: DatabaseSync, name: string, version: number, initial: () => S) {
	function read(): { seq: number; state: S } | undefined {
		try {
			const row = db
				.prepare('SELECT payload FROM checkpoints WHERE name = ? AND version = ?')
				.get(name, version) as { payload: Uint8Array } | undefined;
			if (!row) return;
			const saved = deserialize(zstdDecompressSync(row.payload));
			if (
				saved.name === name &&
				saved.version === version &&
				Number.isSafeInteger(saved.seq) &&
				db.prepare('SELECT 1 FROM events WHERE seq = ?').get(saved.seq)
			)
				return saved;
		} catch {
			// A damaged or incompatible cache must never prevent replay.
		}
	}

	const { seq: after, state } = read() ?? { seq: 0, state: initial() };
	let latest = after;
	let saved = after;
	let timer: NodeJS.Timeout | undefined;
	let stopped = false;

	function advance(seq: number) {
		latest = seq;
		// Coalesce bursts. Keep serialization out of startup and append handlers.
		if (!stopped && !timer && latest - saved >= 10_000) timer = setTimeout(save, 5000).unref();
	}

	async function save() {
		const seq = latest;
		try {
			// Capture the whole graph at this sequence, including shared references.
			const payload = await compress(serialize({ name, version, seq, state }), {
				params: {
					[constants.ZSTD_c_compressionLevel]: 1,
					[constants.ZSTD_c_checksumFlag]: 1
				}
			});
			// A purge, close or new projection may have intervened during compression.
			if (stopped) return;
			db.prepare(
				'INSERT OR REPLACE INTO checkpoints (name, version, payload) VALUES (?, ?, ?)'
			).run(name, version, payload);
			saved = seq;
			timer = undefined;
			advance(latest);
		} catch (error) {
			stopped = true;
			console.warn(`[events] could not checkpoint ${name}`, error);
		}
	}

	return {
		state,
		after,
		advance,
		stop() {
			stopped = true;
			clearTimeout(timer);
		}
	};
}
