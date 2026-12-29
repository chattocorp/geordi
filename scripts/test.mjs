import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { stripVTControlCharacters } from 'node:util';

// wait_for_task returns only the last 40 lines / 4,000 characters. Keep the
// first failure even when another package keeps printing for a minute.
function firstFailure() {
	let owner;
	let title = '';
	const details = [];
	const errors = new Map();
	let collecting = false;

	function read(line) {
		const match = stripVTControlCharacters(line).match(/^(\S+) test:\s*(.*)$/);
		if (!match) return;
		const [, pkg, text] = match;
		if (!text || (owner && owner !== pkg)) return;

		// Vitest prints a short result immediately and the file and stack at
		// the end. Node's test runner uses ✖ or TAP depending on the terminal.
		if (!owner && /^\w*Error:/.test(text)) errors.set(pkg, text.slice(0, 800));
		if (!owner && text === 'Failed') {
			owner = pkg;
			title = errors.get(pkg) ?? text;
		} else if (/^(?:×|✖|not ok \d+\b)\s/.test(text)) {
			if (!owner) {
				owner = pkg;
				title = text;
			}
			collecting = !text.startsWith('×') && title === text;
			if (collecting) details.length = 0;
		} else if (/^FAIL\s/.test(text)) {
			// Vitest may list failures in a different order from their completion.
			const name = title
				.slice(1)
				.trim()
				.replace(/ [\d.]+ms$/, '');
			collecting = !owner || (title.startsWith('×') && text.endsWith(' > ' + name));
			if (collecting) {
				owner = pkg;
				title = text;
			}
		} else if (collecting && details.length < 8) {
			details.push(text.slice(0, 300));
		}
	}

	return {
		read,
		summary: () =>
			owner && [`First test failure in ${owner}`, title.slice(0, 800), ...details].join('\n')
	};
}

export function report(child) {
	const failure = firstFailure();

	for (const [input, output] of [
		[child.stdout, process.stdout],
		[child.stderr, process.stderr]
	]) {
		input.pipe(output, { end: false });
		createInterface({ input }).on('line', failure.read);
	}
	child.on('close', (code) => {
		process.exitCode = code ?? 1;
		const summary = failure.summary();
		if (code && summary) console.error('\n' + summary);
	});
}

if (import.meta.main) {
	const pnpm = process.env.npm_execpath ?? 'pnpm';
	const options = { stdio: ['inherit', 'pipe', 'pipe'] };
	const args = ['-r', '--stream', 'test', ...process.argv.slice(2)];
	report(
		/\.[cm]?js$/.test(pnpm)
			? spawn(process.execPath, [pnpm, ...args], options)
			: spawn(pnpm, args, options)
	);
}
