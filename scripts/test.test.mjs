import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

// Use a child process so the checks cover streaming, exit status and the
// actual tail returned by wait_for_task, including a final unterminated line.
function run(lines, code = 1) {
	const source = `
		import { spawn } from 'node:child_process';
		import { report } from './scripts/test.mjs';
		report(spawn(process.execPath, ['-e', process.env.FIXTURE]));
	`;
	const fixture = `process.stdout.write(${JSON.stringify(lines.join('\n'))}); process.exitCode = ${code};`;
	const { status, stdout, stderr } = spawnSync(
		process.execPath,
		['--input-type=module', '-e', source],
		{
			encoding: 'utf8',
			env: { ...process.env, FIXTURE: fixture }
		}
	);
	assert.equal(status, code, stderr);
	assert.equal(stdout, lines.join('\n'));
	return stderr;
}

test('the first Vitest failure survives interleaved output and reordered reports', () => {
	const summary = run(
		[
			'apps/daemon test:     \x1b[31m× login cleanup 319ms\x1b[0m',
			'apps/web test: FAIL unrelated.spec.ts',
			'apps/daemon test: FAIL later.spec.ts > login cleanup skipped',
			'apps/daemon test: FAIL src/login.spec.ts > login cleanup',
			'apps/web test: noisy output',
			'apps/daemon test: Error: ENOTEMPTY',
			...Array(48).fill('apps/daemon test: ' + 'x'.repeat(350)),
			'apps/daemon test: FAIL last.spec.ts'
		],
		7
	);
	assert.match(summary, /apps\/daemon\nFAIL src\/login.spec.ts > login cleanup\nError: ENOTEMPTY/);
	assert.doesNotMatch(summary, /unrelated|noisy|later|last/);
	assert.ok(summary.length < 3500 && summary.split('\n').length < 35);
});

test('keeps the first result when Vitest never prints a final report', () => {
	assert.match(
		run(['apps/web test: × opens scratchpad 4000ms', 'apps/web test: × later']),
		/opens scratchpad/
	);
});

test('reports Node test failures and startup failures', () => {
	assert.match(
		run(['packages/launch test: ✖ starts forge', 'packages/launch test: AssertionError: failed']),
		/starts forge\nAssertionError/
	);
	assert.match(
		run(['apps/web test: TypeError: config', 'apps/web test: Failed']),
		/TypeError: config/
	);
});

test('successful runs have no extra output', () => {
	assert.equal(run(['apps/web test: × retried', 'apps/web test: Done'], 0), '');
});
