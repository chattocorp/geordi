import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';

// Let execFileSync report a stalled process before Vitest times out the whole test.
const PROCESS_TIMEOUT = 30_000;
vi.setConfig({ testTimeout: PROCESS_TIMEOUT + 5_000 });

it('leaves time for cleanup after the child process deadline', ({ task }) => {
	expect(task.timeout).toBeGreaterThan(PROCESS_TIMEOUT);
});

// Linux CI lacks what Electron needs to start.
const runtimes = ['win32', 'darwin'].includes(process.platform) ? ['node', 'electron'] : ['node'];

it.each(runtimes)('empties a trash that holds an .asar file, in %s', (runtime) => {
	const base = mkdtempSync(join(tmpdir(), 'geordi-trash-'));
	onTestFinished(() => rmSync(base, { recursive: true, force: true }));
	const resources = join(base, '.trash/old/Electron.app/Contents/Resources');
	mkdirSync(resources, { recursive: true });
	// the header of an archive with no files in it: Electron only takes a real one for a directory
	const header = '{"files":{}}';
	const archive = Buffer.alloc(16 + header.length);
	archive.writeUInt32LE(4, 0);
	archive.writeUInt32LE(8 + header.length, 4);
	archive.writeUInt32LE(4 + header.length, 8);
	archive.writeUInt32LE(header.length, 12);
	archive.write(header, 16);
	writeFileSync(join(resources, 'default_app.asar'), archive);

	const executable =
		runtime === 'electron'
			? createRequire(new URL('../../desktop/package.json', import.meta.url))('electron')
			: process.execPath;
	const remove = new URL('./remove.ts', import.meta.url).href;
	const script = `import(${JSON.stringify(remove)}).then((m) => m.emptyTrash(${JSON.stringify(base)}))`;
	execFileSync(executable, ['-e', script], {
		env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
		timeout: PROCESS_TIMEOUT
	});
	expect(existsSync(join(base, '.trash'))).toBe(false);
});
