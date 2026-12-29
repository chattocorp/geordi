import {
	AGENTS,
	PERMISSION_MODES,
	type Agent,
	type AgentExecutables,
	type Harness
} from '@geordi/protocol';
import { agentProgram } from './agents/program.ts';
import { adapterFor } from './agents/adapter.ts';
import { canSandbox } from './sandbox.ts';

export async function createHarnesses(publish: (offers: Harness[]) => void) {
	/** The offers of the executable last seen for each agent. Reuse them on reconnect. */
	const offers = new Map<Agent, { program: string; harness: Promise<Harness> }>();

	async function availableHarnesses(executables: AgentExecutables) {
		const harnesses = await Promise.all(
			AGENTS.map((agent) => {
				const program = agentProgram(agent, process.env, executables[agent]);
				if (!program) {
					offers.delete(agent);
					return null;
				}
				const previous = offers.get(agent);
				if (previous?.program === program) return previous.harness;
				const harness = adapterFor(agent).then(async (adapter) => ({
					agent,
					...(await adapter.offers(program)),
					// Sandboxed only where agents can be (FDR-017).
					permissionModes: PERMISSION_MODES.filter((mode) => mode !== 'sandboxed' || canSandbox())
				}));
				offers.set(agent, { program, harness });
				return harness;
			})
		);
		return harnesses.filter((offer) => offer !== null);
	}

	let executables: AgentExecutables = {};
	let harnesses = await availableHarnesses(executables);

	async function useExecutables(next: AgentExecutables) {
		executables = next;
		const updated = await availableHarnesses(next);
		if (executables !== next) return; // a newer save or reconnect is already being applied
		harnesses = updated;

		publish(updated);
	}
	return {
		useExecutables,
		get current() {
			return harnesses;
		},
		get executables() {
			return executables;
		}
	};
}
