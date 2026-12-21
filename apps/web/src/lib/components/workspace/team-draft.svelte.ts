import { INVITEE, type Invitation } from '#lib/team-invite.ts';
import { problemOf } from '#lib/problem.ts';
import { untrack } from 'svelte';
import { offsetPills, type Pill } from '@geordi/ui/pills';
import { fence } from '#lib/review.ts';
import type { TeamReference } from '#lib/server/workspace-projection.ts';
import type { WorktreeChanges } from '#lib/server/views.ts';
import type { CommentDraft } from './DiffComments.svelte';
import { recipientIds, teamPosts, type Feedback } from './team-feedback.ts';
import {
	matches,
	keyOf,
	pullLabel,
	referenceFor,
	ownerOf,
	scopeTitle,
	type Chat,
	type TeamItem,
	type Selection
} from './team-work.ts';

export type Send = (
	text: string,
	mentions: string[],
	extra?: {
		invite?: Invitation;
		queue?: boolean;
		images?: string[];
		pills?: Pill[];
		reference?: TeamReference;
	}
) => Promise<unknown>;

type Context = Selection & { recipients?: string[] };
type Draft = {
	invite?: Invitation;
	text: string;
	images: string[];
	pills: Pill[];
	comments: Feedback[];
	context?: Context;
	opened?: TeamItem;
	attach?: boolean;
};

function restore(key: string, chat: Chat, id: string): Draft {
	try {
		const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null');
		// Keep a quote attached to a draft from before inline comments.
		if (saved?.selection) {
			const { text, ...picked } = saved.selection;
			saved.comments = [
				{ ...picked, id: crypto.randomUUID(), pull: picked.item.number, quote: text, body: '' }
			];
		}
		if (saved) {
			// Older drafts kept explicit recipients separately from the text.
			for (const recipientId of (saved.mentions ?? []).reverse()) {
				const name =
					'@' + (chat.members.find((m) => m.id === recipientId)?.name ?? 'Former member');
				saved.text = name + ' ' + saved.text;
				saved.pills = [
					{ kind: 'recipient', recipientId, from: 0, to: name.length },
					...offsetPills(saved.pills ?? [], name.length + 1)
				];
			}
			saved.comments ??= [];
			for (const comment of saved.comments)
				comment.recipientId ??= ownerOf(chat, comment.item)?.id ?? id;
			return saved;
		}
	} catch {
		/* Session storage may not be available. */
	}
	return { text: '', images: [], pills: [], comments: [] };
}

export function referenceLabel({ item, scope }: Selection) {
	if (!item) return '';
	if ('number' in item) return 'PR ' + pullLabel(item.number, item.repoId);
	const marks = fence(item.branch, 1);
	return (
		(scopeTitle(scope) ?? 'Local changes') +
		' by ' +
		item.name +
		' on ' +
		marks +
		item.branch +
		marks +
		(item.pull ? ' (PR ' + pullLabel(item.pull, item.repoId) + ')' : '')
	);
}

export function createTeamDraft(
	id: string,
	chat: () => Chat,
	current: () => Selection & { local?: WorktreeChanges },
	onadd: () => void
) {
	const key = 'geordi:draft:team:' + id;
	const saved = untrack(() => restore(key, chat(), id));
	const data = $state({
		invite: saved.invite,
		text: saved.text,
		images: saved.images,
		pills: saved.pills,
		comments: saved.comments
	});
	const addresses = $derived(data.pills.filter((p) => p.kind === 'recipient'));
	const mentions = $derived(recipientIds(addresses));
	const hasMessage = $derived.by(() => {
		if (data.images.length) return true;
		let from = 0;
		for (const pill of addresses) {
			if (data.text.slice(from, pill.from).trim()) return true;
			from = pill.to;
		}
		return !!data.text.slice(from).trim();
	});
	const empty = $derived(!hasMessage && !data.comments.length);
	let pending = $state(false);
	let problem = $state('');
	let detached = $state(saved.attach === false);
	let pinned = $state<Context | undefined>(saved.context);
	const people = $derived(
		chat()
			.members.filter((m) => !m.archived)
			.map((m) => ({
				text: '@' + m.name,
				description: m.description ?? m.model,
				recipientId: m.id
			}))
	);

	// An empty composer follows the review. Once writing starts, even "no
	// comparison" is a choice. Keep it independent of the current sidebar.
	const suggestion = $derived.by((): Context => {
		if (data.comments.length) return { recipients: recipientIds(data.comments) };
		const { item, scope } = current();
		if (detached || !item) return {};
		const owner = ownerOf(chat(), item);
		return { item, scope, recipients: owner && owner.id !== id ? [owner.id] : [] };
	});
	// A restored draft can need the review state on the first run, after the
	// workspace has initialized its tabs from this draft.
	$effect(() => {
		if (hasMessage || mentions.length) pinned ??= untrack(() => suggestion);
		else pinned = undefined;
	});
	const context = $derived(pinned ?? suggestion);
	const targets = $derived(mentions.length ? mentions : (context.recipients ?? []));
	const recipients = $derived(targets.length ? targets : [id]);
	$effect(() => {
		try {
			const { item: opened } = current();
			if (!empty || mentions.length)
				sessionStorage.setItem(
					key,
					JSON.stringify({ ...data, opened, context: pinned } satisfies Draft)
				);
			else sessionStorage.removeItem(key);
		} catch {
			/* Keep the in-memory draft. */
		}
	});

	function sameComparison(comment: Feedback) {
		const { item, scope } = current();
		return (
			!!item && scope === comment.scope && matches(item, referenceFor(comment.item, comment.scope))
		);
	}
	$effect(() => {
		const { local } = current();
		for (const comment of data.comments) {
			if (comment.earlier) continue;
			const source = comment.item;
			if ('number' in source) {
				const pull = chat().pulls.find((p) => keyOf(p) === keyOf(source));
				if (pull?.revision && source.revision && source.revision !== pull.revision)
					comment.earlier = true;
			} else if (sameComparison(comment) && local?.files) {
				const file = local.files.find((f) => f.path === comment.path);
				if (!file || (file.version ?? local.version) !== comment.version) comment.earlier = true;
			}
		}
	});
	const discussion: CommentDraft = $derived({
		comments: data.comments.filter(sameComparison),
		add(comment, version) {
			const { item, scope } = current();
			if (!item) return;
			data.comments.push({
				...comment,
				id: crypto.randomUUID(),
				recipientId: ownerOf(chat(), item)?.id ?? id,
				ref: referenceLabel({ item, scope }),
				item,
				scope,
				version
			});
			onadd();
		},
		edit(key, body) {
			const comment = data.comments.find((c) => c.id === key);
			if (comment) comment.body = body;
		},
		remove(key) {
			data.comments = data.comments.filter((c) => c.id !== key);
		}
	});

	async function submit(send: Send, posted: () => void, queue = false) {
		if (empty || pending) return;
		pending = true;
		problem = '';
		try {
			const { text, images } = data;
			// The message carries the names in place. Routing already has their IDs.
			const pills = data.pills.filter((p) => p.kind !== 'recipient');
			const reference = context.item ? referenceFor(context.item, context.scope) : undefined;
			const posts = teamPosts(
				data.comments,
				targets,
				!hasMessage ? '' : pills.length ? text : text.trim(),
				!!images.length,
				reference,
				referenceLabel(context)
			);
			if (posts.some((post) => post.text.length > 32000)) {
				problem = 'Message too long. Select fewer lines or shorten your message.';
				return;
			}
			if (data.comments.some((c) => !people.some((p) => p.recipientId === c.recipientId))) {
				problem = 'Choose an active agent for each comment.';
				return;
			}
			const invite = mentions.includes(INVITEE) ? data.invite : undefined;
			if (invite && !hasMessage) {
				problem = 'Write a first assignment for the new agent.';
				return;
			}
			if (
				targets.some(
					(target) =>
						!(invite && target === INVITEE) && !people.some((p) => p.recipientId === target)
				)
			) {
				problem = 'Choose an active agent for your message.';
				return;
			}
			for (const post of posts) {
				const { text: message, mentions, reference, withDraft } = post;
				if (
					(invite && withDraft) ||
					queue ||
					reference ||
					(withDraft && (pills.length || images.length))
				) {
					await send(message, mentions, {
						...(invite && withDraft && { invite }),
						...(queue && { queue }),
						...(reference && { reference }),
						...(withDraft && images.length && { images }),
						...(withDraft &&
							pills.length && { pills: offsetPills(pills, message.length - text.length) })
					});
				} else await send(message, mentions);
				// Only discard what was accepted. Retrying must not repeat earlier reviews.
				data.comments = data.comments.filter((c) => !post.commentIds.includes(c.id));
				if (withDraft || !data.comments.length) {
					data.images = [];
					data.pills = [];
					data.text = '';
					pinned = undefined;
					detached = false;
				}
				posted();
			}
		} catch (error) {
			problem = 'Could not send. ' + problemOf(error, 'Check the recipients and try again.');
		} finally {
			pending = false;
		}
	}

	return {
		data,
		initialItem: saved.opened,
		submit,
		sameComparison,
		get pending() {
			return pending;
		},
		get problem() {
			return problem;
		},
		get discussion() {
			return discussion;
		},
		get context() {
			return context;
		},
		get people() {
			return people;
		},
		get recipients() {
			return recipients;
		},
		get hasMessage() {
			return hasMessage;
		},
		get empty() {
			return empty;
		},
		navigate() {
			detached = false;
		},
		detach() {
			detached = true;
			if (pinned) pinned = { recipients: pinned.recipients };
		},
		get mentions() {
			return mentions;
		}
	};
}

export type TeamDraft = ReturnType<typeof createTeamDraft>;
