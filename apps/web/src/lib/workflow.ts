import type { Flow } from './attention.ts';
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
	/** The steps whose `message` the person was shown, in the conversation. */
	noted: number[];
	/** The steps a person approved (their `approved` checks: human gates). */
	approved: number[];
	/** How each check of the steps left behind stood when the workflow moved on, by step. */
	outcomes: Record<number, CheckState[]>;
	/**
	 * Auto mode: Geordi moves on once the current step's checks pass, and sends the agent
	 * what failed when they don't.
	 */
	auto: boolean;
	/** How often auto mode sent this step's failures back to the agent. */
	retries: number;
	/** Why auto mode turned itself off (in workflows from before it got stuck instead). */
	autoStopped?: string;
	/**
	 * Auto mode could not get the step done by itself: it waits for the person, who approves
	 * it (to go on) or writes to the agent (to have it try again).
	 */
	stuck?: { step: number; reason: string };
	/** When the person last moved the workflow on (started, moved on, approved, had a stuck step tried again). */
	actedAt?: string;
	/** When the workflow was done (moved on past its last step). */
	finishedAt?: string;
};

/**
 * Where a workflow stands, as far as telling the person goes (FDR-008): `going` while auto
 * mode carries it on by itself, `gate` while its step waits for the person's approval,
 * `finishedAt` once it is done.
 */
export function flowOf(workflow: Workflow | null): Flow | undefined {
	if (!workflow) return undefined;
	const done = workflow.step >= workflow.steps.length;
	const gate =
		!done &&
		workflow.steps[workflow.step].checks.some(
			(check) => 'builtin' in check && check.builtin === 'approved'
		) &&
		!workflow.approved.includes(workflow.step);
	const stuck = !done && workflow.stuck?.step === workflow.step;
	return {
		going: workflow.auto && !done && !gate && !stuck,
		gate,
		stuck,
		finishedAt: done ? (workflow.finishedAt ?? null) : null
	};
}

/** A workflow as pages show it: with how each of the current step's checks stands. */
export type WorkflowView = Workflow & { states: CheckState[] };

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
		if ('builtin' in check && check.builtin === 'approved')
			return workflow.approved.includes(step) ? 'passed' : 'waiting';
		if ('builtin' in check)
			return builtinState(check.builtin, standing?.changes ?? null, standing?.upstream);
		if (running(checkJob(step, index))) return 'running';
		const result = workflow.results[resultKey(step, index)];
		if (!result) return 'unknown';
		return result.status === 0 ? 'passed' : 'failed';
	});
}
