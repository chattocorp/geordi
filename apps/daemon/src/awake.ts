import { spawn, type ChildProcess } from 'node:child_process';
import { powershellCommand } from './session-process.ts';

/** How often to look whether agents are at work: well within the shortest idle sleep. */
const EVERY_MS = 2000;

/**
 * Starts the process that keeps this computer from sleeping for as long as it runs. The
 * display may still turn off. It ends with the process `pid` (us), however that goes, so
 * that nothing is left keeping the computer awake.
 */
export function holdAwake(pid = process.pid): ChildProcess {
	if (process.platform === 'darwin')
		return spawn('/usr/bin/caffeinate', ['-i', '-w', String(pid)], { stdio: 'ignore' });

	if (process.platform === 'win32') {
		// ES_CONTINUOUS | ES_SYSTEM_REQUIRED, which lasts as long as the thread that asked for it
		const { file, args, options } = powershellCommand(
			`$daemon = [System.Diagnostics.Process]::GetProcessById(${pid})
			$power = Add-Type -PassThru -Name Power -Namespace Geordi -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);'
			if (!$power::SetThreadExecutionState([uint32]2147483649)) { exit 1 }
			$daemon.WaitForExit()
			exit 0`
		);
		return spawn(file, args, { ...options, stdio: ['ignore', 'ignore', 'inherit'] });
	}

	// `sleep` too: GNOME suspends an idle computer without looking at `idle` locks.
	// `cat` ends when its input does, which is when we do.
	return spawn(
		'systemd-inhibit',
		['--what=idle:sleep', '--mode=block', '--who=Geordi', '--why=Agents are working', 'cat'],
		{ stdio: ['pipe', 'ignore', 'inherit'] }
	);
}

/** Keeps the computer from sleeping while agents are `busy`, once turned on in Settings (FDR-005). */
export function keepAwake(busy: () => boolean, start: () => ChildProcess = holdAwake) {
	let on = false;
	let held: ChildProcess | null = null;

	function look() {
		if (!on || !busy()) {
			held?.kill();
			held = null;
			return;
		}
		if (held) return;
		const child = start();
		held = child;
		/** Not tried again until it is turned on anew, or the forge reconnects. */
		const refused = (why: string) => {
			if (held !== child) return;
			console.warn(`could not keep the computer awake: ${why}`);
			on = false;
			held = null;
		};
		child.on('error', (error) => refused(error.message));
		child.on('exit', (code) => {
			if (code) refused(`the system refused (exit code ${code})`);
			// ended by someone else: the next look starts another
			else if (held === child) held = null;
		});
	}

	setInterval(look, EVERY_MS).unref();
	return {
		set(next: boolean) {
			on = next;
			look();
		}
	};
}
