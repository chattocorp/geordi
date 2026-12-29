import { error } from '@sveltejs/kit';
import { INVITEE, nextName, type Invitation } from '#lib/team-invite.ts';
import type { Harness, Preset } from '@geordi/protocol';
import { chosenOf, settingsFor } from './workspace-settings.ts';
import {
	memberId,
	type createWorkspaceProjection,
	type TeamReference,
	type Workspace
} from './workspace-projection.ts';
import type { Limits, NewWorkspace } from './workspaces.ts';

/** Deliveries between two sessions of a team, in both directions, since the last human input. */
export const PAIR_DELIVERY_LIMIT = 50;

export type Recruitment = {
	choice: Partial<Invitation>;
	presets?: Preset[];
	offered: Harness[] | null;
};

type Seat = NewWorkspace & { role?: string; invitedName?: string };

export type RecipientOptions = {
	reference?: TeamReference;
	worktree?: string;
	base?: string;
	recruit?: Recruitment;
	queue?: boolean;
};
type CreateSession = (
	options: Seat & { parentId: string; teammate?: Workspace; worktreeId?: string; base?: string },
	actor: string | null
) => string;

export function createTeamMessages(
	projection: ReturnType<typeof createWorkspaceProjection>,
	find: (id: string) => Workspace,
	limits: Limits,
	depthOf: (workspace: Workspace) => number,
	refuseHeld: (id: string) => void,
	refuseBranch: (branch: string) => void
) {
	/** Stops circular exchanges: refuses a message if the sender's limit with any recipient is reached. */
	function ensurePairBudget(root: string, from: string, recipients: Workspace[]) {
		const spent = recipients.filter(
			({ id }) => projection.deliveriesBetween(root, from, id) >= PAIR_DELIVERY_LIMIT
		);
		if (!spent.length) return;
		// an agent working in another repository has neither teammates to message nor the chat
		const instead = find(from).team?.delegated
			? 'Finish your turn with a final reply instead.'
			: 'You can still message other teammates, or post a public update without mentions.';
		error(
			429,
			`Message limit reached with ${spent.map((w) => w.team?.name).join(', ')}: ${PAIR_DELIVERY_LIMIT} messages between your two sessions since the person's last input. No message was sent. ${instead} The limit resets when the person writes or answers a question.`
		);
	}

	function destination(
		root: Workspace,
		sender: Workspace | null,
		mentions: string[],
		{ reference, worktree, base }: RecipientOptions
	) {
		const author = sender?.id ?? null;
		const from = sender && memberId(sender);
		if (
			reference &&
			'pull' in reference &&
			reference.worktreeId &&
			reference.worktreeId !== worktree
		)
			error(409, 'The pull request changed worktrees. Reopen the comparison.');
		const target = reference && 'worktree' in reference ? reference.worktree : worktree;
		const fresh = target === 'own';
		if (base !== undefined) {
			if (!fresh) error(400, 'A base is only for a new worktree');
			refuseBranch(base);
		}
		if (fresh && (author !== root.id || mentions.length !== 1 || mentions[0] === from))
			error(400, 'Only the lead can start a new worktree, for one other teammate');
		if (author && target !== undefined && !mentions.length)
			error(400, 'Choose a teammate for the worktree');
		const owner = target === undefined || fresh ? undefined : projection.get().get(target);
		if (target !== undefined && !fresh) {
			if (
				!owner ||
				owner.worktreeId !== target ||
				owner.team?.root !== root.id ||
				(author && owner.team.delegated) ||
				owner.archivedAt
			)
				error(400, 'Unknown team worktree');
			refuseHeld(target);
			if (
				reference &&
				'worktree' in reference &&
				owner.worktree?.branch &&
				reference.branch !== owner.worktree.branch
			)
				error(409, 'The worktree changed branches. Reopen the comparison.');
		}

		return { target, owner, author, from };
	}

	function invitation(root: Workspace, author: string | null, recruit: Recruitment): Seat {
		if (depthOf(root) + 1 > limits.depth) error(403, 'Agent depth limit reached');
		refuseHeld('repo:' + root.repoId);
		const { choice, offered, presets } = recruit;
		const preset = presets?.find((p) => p.name === choice.preset);
		if (choice.preset && !preset) error(409, 'This role is no longer available.');
		const agent = preset?.agent ?? choice.agent ?? root.agent;
		const harness = offered?.find((h) => h.agent === agent);
		if (!harness) error(409, 'This provider is unavailable.');
		if (
			choice.name &&
			choice.name !==
				nextName(
					[...projection.get().values()]
						.filter((w) => w.team?.root === root.id)
						.map((w) => w.team?.name)
				)
		)
			error(409, 'The team changed. Remove the invitation and add the agent again.');
		const settings = chosenOf({
			...settingsFor(agent, author && !preset ? root : null, preset ?? choice, harness),
			permissionMode: author
				? root.settings.permissionMode
				: (choice.permissionMode ?? root.settings.permissionMode)
		});
		return {
			repoId: root.repoId,
			agent,
			settings,
			prompt: '',
			invitedName: choice.name,
			...(preset && {
				preset: { name: preset.name, label: preset.label },
				role: preset.description
			})
		};
	}

	/** Check the whole post before opening any sessions. A queued reply waits for publication. */
	function resolveRecipients(
		root: Workspace,
		members: Map<string, Workspace[]>,
		sender: Workspace | null,
		mentions: string[],
		options: RecipientOptions,
		create: CreateSession
	) {
		const { reference, base, recruit, queue } = options;
		const { target, owner, author, from } = destination(root, sender, mentions, options);
		let seat: Seat | undefined;
		if (recruit) {
			if (
				(author && author !== root.id) ||
				target === 'own' ||
				owner?.team?.delegated ||
				!mentions.includes(INVITEE) ||
				queue
			)
				error(400, 'Invite a teammate to an existing checkout in this repository.');

			seat = invitation(root, author, recruit);
		}
		const addresses = [...new Set(mentions.length ? mentions : author ? [] : [root.id])];
		if (reference?.path && addresses.length !== 1)
			error(400, 'Choose one recipient for each review');
		refuseHeld(root.id);
		// Validate the full fan-out before creating any sessions. A bare ping goes
		// to the original session, never to whichever branch was last busy.
		const plans = addresses
			.filter((key) => !seat || key !== INVITEE)
			.map((key) => {
				const sessions = members.get(key);
				if (!sessions) error(400, 'Unknown team member. Use member IDs from read_chat.');
				const member = sessions[0];
				// A person can discuss another repository with the lead. Never start a
				// session in a foreign checkout or move a supervised agent into the team.
				const session =
					target === undefined || member.team?.delegated || owner?.team?.delegated
						? member
						: sessions.find((w) => w.worktreeId === target);
				// Another active session of the sender may be on the wrong branch.
				if (key === from && target === undefined && member.id !== key)
					error(
						400,
						'Your original session is archived. Set worktree to a worktreeId from read_chat.'
					);
				if (session?.id === author)
					error(
						400,
						'A session cannot message itself. To reach yourself in another worktree, set worktree to a worktreeId from read_chat.'
					);
				refuseHeld(member.id);
				if (session) {
					refuseHeld(session.id);
					refuseHeld(session.worktreeId);
				} else {
					if (depthOf(root) + 1 > limits.depth) error(403, 'Agent depth limit reached');
					refuseHeld(`repo:${root.repoId}`);
					chosenOf(member.settings);
				}
				return { member, session };
			});
		if (author)
			ensurePairBudget(
				root.id,
				author,
				plans.flatMap(({ session }) => session ?? [])
			);
		if (
			limits.children < 1 &&
			(seat || plans.some(({ session: s }) => !s || (s.parentId && s.status !== 'running')))
		)
			error(429, 'No teammates can run: GEORDI_AGENT_MAX_CHILDREN is 0');
		// A queued reply is still retractable. Publish it only when the lead takes it.
		if (queue) {
			if (author || plans.length !== 1 || plans[0].session?.id !== root.id)
				error(400, 'Only replies to the lead can be queued here.');

			if (root.status !== 'idle' || root.queue.length) return { queued: true } as const;
		}
		const recipients = plans.map(
			({ member, session }) =>
				session ??
				find(
					create(
						{
							repoId: root.repoId,
							parentId: root.id,
							teammate: member,
							agent: member.agent,
							preset: member.preset,
							settings: member.settings,
							...(owner && { worktreeId: owner.id }),
							base: owner?.base ?? base,
							prompt: ''
						},
						author
					)
				)
		);
		let added;
		if (seat) {
			const worktreeId = owner?.id ?? root.id;
			const member = find(
				create(
					{ ...seat, parentId: root.id, worktreeId, base: (owner ?? root).base ?? undefined },
					author
				)
			);
			const index = addresses.indexOf(INVITEE);
			addresses[index] = member.id;
			recipients.splice(index, 0, member);
			added = { id: member.id, name: member.team!.name, worktreeId };
		}

		return { queued: false, recipients, addresses, target, added, from } as const;
	}

	return { ensurePairBudget, resolveRecipients };
}
