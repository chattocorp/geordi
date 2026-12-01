import {
	builtinState,
	checkJob,
	type CheckState,
	type Changes,
	type Upstream,
	type WorkflowStep
} from '@geordi/protocol';

/* A workspace's workflow (FDR-022), as the forge keeps it and pages show it. */

export type CheckResult = { run: number; status: number; output?: string; at: string };

/** A workspace's workflow, as far as it has got. */
export type Workflow = {
	steps: WorkflowStep[];
	/** The current step; `steps.length` once it is done. */
	step: number;
	/** How many times checks were started. */
	run: number;
	/** Each command's last result, by `step.check`. */
	results: Record<string, CheckResult>;
	/** The steps passed over checks that did not pass. */
	overruled: number[];
};

export const resultKey = (step: number, check: number) => `${step}.${check}`;

/**
 * How each of a step's checks stands: commands by their last result in this run (or
 * `running` while their terminal is), built-ins by how the work stands now.
 */
export function checkStates(
	workflow: Workflow,
	step: number,
	running: (job: string) => boolean,
	standing: { changes: Changes | null; upstream?: Pick<Upstream, 'pull'> | null } | null
): CheckState[] {
	return (workflow.steps[step]?.checks ?? []).map((check, index) => {
		if ('builtin' in check)
			return builtinState(check.builtin, standing?.changes ?? null, standing?.upstream);
		if (running(checkJob(step, index))) return 'running';
		const result = workflow.results[resultKey(step, index)];
		if (!result) return 'unknown';
		return result.status === 0 ? 'passed' : 'failed';
	});
}
