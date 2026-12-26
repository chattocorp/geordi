<script lang="ts" module>
	import { getContext, setContext, type Snippet } from 'svelte';

	const TEXT = Symbol('composer text');

	/** Puts the cursor back in the text of the composer around, if there is one. */
	export const composerText = () => getContext<(() => void) | undefined>(TEXT);
</script>

<script lang="ts">
	import type { FileMatch } from '@geordi/protocol';
	import {
		pullTitles,
		references,
		referenceToken,
		referenceLook,
		link,
		combine,
		searchLater,
		type Reference
	} from './references.ts';
	import TeamAvatar from './TeamAvatar.svelte';
	import { untrack } from 'svelte';
	import { composerEditor } from './composer-editor.ts';
	import { offsetPills, type Pill, type CheckPaths } from './pills.ts';
	import type { Attachment } from 'svelte/attachments';
	import type { HTMLFormAttributes, HTMLTextareaAttributes } from 'svelte/elements';
	import Button from './Button.svelte';
	import { submitOnEnter } from './keys.ts';
	import {
		completionQuery,
		fileMention,
		fileCompletion,
		matching,
		type Completion
	} from './completions.ts';

	type Props = {
		/** Whether to put the cursor in the text when it appears: where writing is what one came for. */
		focused?: boolean;
		/** Whoever this is written to is at work: a light goes round its edge. */
		live?: boolean;
		/** Attributes for the form: a remote form (`{...createThing}`), or `{ onsubmit }`. */
		form: HTMLFormAttributes;
		/** A visible label above the text. Without one, the placeholder names the field. */
		label?: string;
		placeholder: string;
		/** How many lines the text has room for at least; it grows with what is written. */
		rows?: number;
		/** Attributes for the textarea, e.g. a remote form field. Use this or bind `value`. */
		field?: HTMLTextareaAttributes;
		value?: string;
		disabled?: boolean;
		/** A suggested reply to send or edit inside an empty composer. */
		suggestion?: string | null;
		/** Replaces what keys do in the text. By default, Enter submits. */
		onkeydown?: (event: KeyboardEvent) => void;
		/**
		 * Available commands and skills, offered after a `/` and filtered by the current
		 * word. Arrow keys and Enter (or Tab) choose one, Escape puts them away.
		 */
		completions?: Completion[];
		/** Only explicit choices create recipient pills. */
		recipients?: (Completion & { recipientId: string })[];
		invitations?: Completion[];
		recipientIcon?: Snippet<[name: string]>;
		pills?: Pill[];
		paths?: CheckPaths;
		files?: (query: string) => PromiseLike<FileMatch[]>;
		/** What the completions are, for those who can't see them: "Commands". */
		completionsLabel?: string;
		/** What is wrong with the input, if anything. */
		problems?: string[];
		/** Optional attachments above the text. */
		attachments?: Snippet;
		onpaste?: (event: ClipboardEvent) => void;
		/** Fields above the text (and hidden inputs). */
		header?: Snippet;
		/** The row under the text: options on the left, the submit button on the right. */
		footer: Snippet;
	};
	let {
		form,
		label,
		placeholder,
		rows = 3,
		field,
		value = $bindable(''),
		disabled = false,
		onkeydown = submitOnEnter,
		completions = [],
		recipients = [],
		invitations = [],
		recipientIcon,
		pills = $bindable([]),
		paths,
		files,
		completionsLabel = 'Completions',
		problems = [],
		attachments,
		onpaste,
		header,
		footer,
		live = false,
		focused = false,
		suggestion
	}: Props = $props();

	const id = $props.id();
	const source = references();
	const pulls = pullTitles();
	// Keep the native field for remote form bindings, validation and reset.
	let text = $state<HTMLTextAreaElement>()!;
	let editor = $state.raw<ReturnType<typeof composerEditor>>();
	let typed = $state('');
	let caret = $state(-1);
	let writing = $state(false);
	let submitted = $state(false);
	const attach: Attachment<HTMLDivElement> = (node) =>
		untrack(() => {
			const instance = composerEditor(node, {
				pulls,
				keydown,
				paste: (event) => onpaste?.(event),
				get paths() {
					return paths;
				},
				change(words, next) {
					typed = words;
					pills = next;
					text.value = words;
					text.dispatchEvent(new Event('input', { bubbles: true }));
				},
				cursor(pos, active) {
					caret = pos;
					writing = active;
				}
			});
			editor = instance;
			const form = node.closest('form')!;
			const sent = () => (submitted = true);
			const reset = () => {
				pills = [];
				typed = '';
				if (!field) value = '';
				instance.reset('', []);
			};
			const dropped = (event: CustomEvent<{ text: string; pills: Pill[] }>) => {
				const { from, to } = instance.view.state.selection.main;
				const doc = instance.view.state.doc;
				const before = from && !/\s/.test(doc.sliceString(from - 1, from)) ? ' ' : '';
				const after = to < doc.length && !/\s/.test(doc.sliceString(to, to + 1)) ? ' ' : '';
				instance.insert(
					before + event.detail.text + after,
					offsetPills(event.detail.pills, before.length)
				);
			};
			form.addEventListener('composerinsert', dropped as EventListener);
			form.addEventListener('submit', sent);
			form.addEventListener('reset', reset);
			if (focused) instance.view.focus();
			return () => {
				form.removeEventListener('composerinsert', dropped as EventListener);
				form.removeEventListener('submit', sent);
				form.removeEventListener('reset', reset);
				instance.destroy();
			};
		});
	$effect(() => {
		const words = String((field ? field.value : value) ?? '').replace(/\r\n?/g, '\n');
		const instance = editor;
		const current = pills;
		untrack(() => {
			typed = words;
			instance?.reset(words, current);
		});
	});
	$effect(() => {
		const instance = editor;
		const combo = !!(token || files || completions.length || recipients.length);
		const attrs: Record<string, string> = {
			id,
			role: combo ? 'combobox' : 'textbox',
			'aria-label': label || placeholder,
			'aria-multiline': 'true',
			'aria-disabled': String(disabled),
			placeholder: offered ? '' : placeholder
		};
		if (combo) {
			attrs['aria-autocomplete'] = 'list';
			attrs['aria-expanded'] = String(shown.length > 0);
			if (shown.length) {
				attrs['aria-controls'] = listId;
				if (!waiting) attrs['aria-activedescendant'] = listId + '-' + active;
			}
		}
		const blocked = disabled;
		untrack(() => instance?.configure(attrs, blocked));
	});
	$effect(() => {
		if (!submitted || disabled || !editor) return;
		submitted = false;
		if (document.activeElement === document.body || text.form?.contains(document.activeElement))
			editor.view.focus();
	});

	/** The text the completions were put away for, with Escape: until it is another. */
	let dismissed = $state<string>();
	let active = $state(0);
	const token = $derived.by(() => {
		if (!source || !writing || typed === dismissed || caret < 0) return;
		const t = referenceToken(typed, caret);
		if (
			!t ||
			(t.prefix === '@' && recipients.length) ||
			pills.some((p) => p.from < t.end && p.to > t.start)
		)
			return;
		return t;
	});
	let remote = $state.raw<Reference[]>([]);
	$effect(() => {
		remote = [];
		if (source && token?.prefix === '#')
			return searchLater(source, token.query, (items) => (remote = items));
	});
	const choices = $derived(
		source && token
			? combine(source.local(token.prefix, token.query), token.prefix === '#' ? remote : [])
			: []
	);
	const slash = $derived(
		completions.length && writing && typed !== dismissed && caret >= 0
			? /(?:^|\s)(\/[^\s/]*)$/.exec(typed.slice(0, caret))?.[1]
			: undefined
	);
	const query = $derived(slash ? completionQuery(slash) : null);
	const hasTeam = $derived(recipients.length > 0);
	const mention = $derived.by(() => {
		if ((!files && !hasTeam) || !writing || typed === dismissed || caret < 0) return null;
		const token = fileMention(typed, caret, hasTeam);
		// Editing beside a pill must never complete over it.
		if (!token || pills.some((p) => p.from < token.end && p.to > token.start)) return null;
		return token;
	});
	let fileResults = $state.raw<Completion[]>([]);
	let resultsFrom: typeof files;
	let loadingFiles = $state(false);
	let showFileProgress = $state(false);
	let fileError = $state(false);
	let previous = Promise.resolve();
	const people = $derived(
		mention && !mention.query.includes('/') && !mention.query.startsWith('.')
			? [...matching(recipients, mention.query), ...matching(invitations, mention.query)]
			: []
	);
	const fileQuery = $derived(mention?.query || undefined);
	const waiting = $derived(loadingFiles && !people.length);
	$effect(() => {
		const search = files;
		const wanted = fileQuery;
		if (wanted === undefined || resultsFrom !== search) {
			fileResults = [];
			active = 0;
		}
		resultsFrom = search;
		fileError = false;
		loadingFiles = wanted !== undefined && !!search;
		if (wanted === undefined || !search) return;
		let current = true;
		// Coalesce typing, including edits made while a cold index is still building.
		const timer = setTimeout(() => {
			previous = previous.then(async () => {
				if (!current) return;
				try {
					const matches = await search(wanted);
					if (current) {
						const selected = active > 0 ? shown[active]?.text : undefined;
						fileResults = matches.map(fileCompletion);
						active = selected
							? Math.max(
									0,
									[...people, ...fileResults].findIndex((row) => row.text === selected)
								)
							: 0;
					}
				} catch {
					if (current) {
						fileResults = [];
						fileError = true;
					}
				} finally {
					if (current) loadingFiles = false;
				}
			});
		}, 150);
		return () => {
			current = false;
			clearTimeout(timer);
		};
	});
	const waitingForFirstResults = $derived(loadingFiles && !fileResults.length);
	$effect(() => {
		showFileProgress = false;
		if (!waitingForFirstResults) return;
		const timer = setTimeout(() => (showFileProgress = true), 500);
		return () => clearTimeout(timer);
	});
	const shown = $derived(
		choices.length
			? choices
			: mention
				? [...people, ...(!people.length || !loadingFiles ? fileResults : [])]
				: query === null
					? []
					: matching(completions, query)
	);
	$effect.pre(() => {
		void query;
		void token;
		if (!mention || hasTeam) active = 0;
	});
	const listId = `${id}-completions`;
	$effect(() => {
		if (shown.length)
			document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
	});

	function complete(completion: Completion) {
		if (token && completion.href) {
			editor?.complete(token.start, token.end, link({ ...completion, href: completion.href }), {
				kind: 'reference'
			});
			return;
		}
		if (!mention) {
			if (slash)
				editor?.complete(
					caret - slash.length,
					caret + /^\S*/.exec(typed.slice(caret))![0].length,
					completion.text,
					{ kind: 'skill' }
				);
			return;
		}
		if (completion.invite) completion = completion.invite();
		if (completion.recipientId) {
			editor?.complete(mention.start, mention.end, completion.text, {
				kind: 'recipient',
				recipientId: completion.recipientId
			});
			return;
		}
		const path = /\s/.test(completion.text) ? JSON.stringify(completion.text) : completion.text;
		editor?.complete(mention.start, mention.end, '@' + path, { kind: 'file' });
	}
	let available = $derived(suggestion);
	const offered = $derived(!disabled && !(field ? field.value : value) ? available : null);

	function takeSuggestion(words: string, send: boolean) {
		available = null;
		editor?.insert(words, []);
		if (send) text?.form?.requestSubmit();
	}

	function keydown(event: KeyboardEvent) {
		const plainKey = !event.isComposing && !event.altKey && !event.metaKey && !event.ctrlKey;
		if (offered && plainKey && event.key === 'Tab' && !event.shiftKey) {
			event.preventDefault();
			takeSuggestion(offered, false);
			return;
		}
		if ((token || mention) && plainKey && event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			dismissed = typed;
			return;
		}
		if (shown.length && plainKey && !waiting) {
			const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
			if (step) {
				event.preventDefault();
				active = (active + step + shown.length) % shown.length;
				return;
			}
			if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
				dismissed = typed;
				return;
			}
			const chosen = shown[active] ?? shown[0];
			// Enter confirms a recipient even if the name is already fully typed.
			const choosing =
				(event.key === 'Tab' ||
					(event.key === 'Enter' &&
						(chosen.href || chosen.invite || chosen.recipientId || chosen.text !== typed))) &&
				!event.shiftKey;
			if (choosing) {
				event.preventDefault();
				complete(chosen);
				return;
			}
		}
		onkeydown(event);
	}
	// what is chosen in it (an agent, a model) is chosen for the text: back to writing it
	setContext(TEXT, () => editor?.view.focus());
</script>

{#snippet highlighted(parts: NonNullable<Completion['file']>['name'])}
	{#each parts as part, index (index)}
		{#if part.hit}<mark class="bg-transparent font-semibold text-accent-ink">
				{part.text}
			</mark>{:else}{part.text}{/if}
	{/each}
{/snippet}

<!-- Where people write to agents: a prompt, a reply, an issue. Enter submits. -->
<form
	{...form}
	data-live={live || undefined}
	class="group/composer @container edge-live relative flex min-h-0 flex-col card-float pt-2 focus-within:ring-faint data-dropping:ring-accent/60 motion-safe:transition-shadow"
>
	{#if mention && !shown.length && ((loadingFiles && showFileProgress) || fileError)}
		<div
			role="status"
			class="absolute inset-x-0 bottom-full z-10 mb-2 max-w-lg card-float px-4 py-2 text-sm text-muted"
		>
			{loadingFiles ? 'Finding files…' : 'Could not search repository files'}
		</div>
	{/if}
	{#if shown.length}
		<!-- Above the text, which is at the bottom of the page: what fits, and the rest scrolls.
		     Pressing anything in it leaves the cursor in the text. -->
		<div
			id={listId}
			role="listbox"
			aria-busy={loadingFiles || undefined}
			tabindex="-1"
			aria-label={choices.length
				? 'References'
				: mention
					? recipients.length
						? 'Team and files'
						: 'Repository files'
					: completionsLabel}
			class={[
				'absolute inset-x-0 bottom-full z-10 mb-2 max-h-72 overflow-y-auto card-float p-2',
				mention && 'max-w-lg'
			]}
			onmousedown={(event) => event.preventDefault()}
		>
			{#each shown as completion, index (completion.href ?? completion.recipientId ?? (completion.file ? 'file:' : 'word:') + completion.text)}
				{#if people.length && (index === 0 || index === people.length)}
					<div role="presentation" class="px-2 py-1 label">{index === 0 ? 'Team' : 'Files'}</div>
				{/if}
				<!-- (the keys are the text's: the cursor stays in it) -->
				<div
					id="{listId}-{index}"
					role="option"
					tabindex="-1"
					aria-selected={!waiting && index === active}
					aria-disabled={waiting || undefined}
					aria-label={mention ? completion.text : undefined}
					title={mention ? completion.text : undefined}
					class={['menu-item cursor-pointer', index === active && 'item-picked']}
					onmousedown={() => !waiting && complete(completion)}
					onmousemove={() => !waiting && (active = index)}
				>
					{#if completion.href}
						{@const look = referenceLook(
							completion.text,
							completion.href,
							completion.title,
							pulls?.()
						)}
						{#if look.icon}<span aria-hidden="true" class={['size-4 shrink-0', look.icon]}
							></span>{:else}<TeamAvatar name={completion.text.slice(1)} inline />{/if}
						<span class="max-w-2/3 truncate font-medium">{completion.text}</span>
						{#if completion.description}<span class="truncate text-xs text-muted">
								{completion.description}
							</span>{/if}
					{:else if completion.file}
						<span
							aria-hidden="true"
							class={[
								'mx-1 icon-[lucide--file] size-4 shrink-0',
								index === active && 'text-accent-ink'
							]}
						></span>
						<span class="flex min-w-0 flex-1 items-baseline gap-2">
							<span class="max-w-full shrink-0 truncate code font-medium text-ink">
								{@render highlighted(completion.file.name)}
							</span>
							{#if completion.file.directory.length}
								<span class="min-w-0 truncate text-left code-dense text-muted" dir="rtl">
									<bdi>{@render highlighted(completion.file.directory)}</bdi>
								</span>
							{/if}
						</span>
						{#if index === active}
							<span
								aria-hidden="true"
								class="mr-1 icon-[lucide--corner-down-left] size-3.5 shrink-0 text-muted"
							></span>
						{/if}
					{:else if completion.invite}
						<span class="mx-1 icon-[lucide--user-plus] size-4 shrink-0"></span>
						<span class="truncate">{completion.text}</span>
						<span class="truncate text-xs text-muted">{completion.description ?? ''}</span>
					{:else if completion.recipientId}
						{@render recipientIcon?.(completion.text.slice(1))}
						<span class="max-w-1/2 min-w-0 shrink-0 truncate font-medium text-ink">
							{completion.text}
						</span>
						{#if completion.description}<span class="min-w-0 truncate text-xs text-muted">
								{completion.description}
							</span>{/if}
						{#if index === active}
							<span
								aria-hidden="true"
								class="mr-1 ml-auto icon-[lucide--corner-down-left] size-3.5 shrink-0 text-muted"
							></span>
						{/if}
					{:else}
						<span title={completion.text} class="min-w-0 truncate code text-ink">
							{completion.text}
						</span>
						{#if completion.hint}
							<span class="max-w-1/3 shrink-0 truncate code-dense text-muted">
								{completion.hint}
							</span>
						{/if}
						{#if completion.description}
							<span class="min-w-0 truncate">{completion.description}</span>
						{/if}
					{/if}
				</div>
			{/each}
		</div>
	{/if}
	<fieldset {disabled} class="min-w-0 shrink-0">
		{#if label}<label for={id} class="block px-4 pt-2 text-sm font-medium">{label}</label>{/if}
		{@render header?.()}
		{@render attachments?.()}
		<div class="grid">
			{#if offered}
				<div
					role="group"
					aria-label="Suggested reply"
					class="pointer-events-none relative z-1 col-start-1 row-start-1 mx-4 my-2 max-h-40 min-w-0 self-start overflow-y-auto overscroll-contain text-muted"
				>
					<span
						role="button"
						tabindex="0"
						title="Send suggested reply"
						class="pointer-events-auto wrap-anywhere whitespace-pre-wrap hover:text-ink"
						onclick={() => takeSuggestion(offered, true)}
						onkeydown={(event) => {
							if (event.key === 'Enter' || event.key === ' ') {
								event.preventDefault();
								takeSuggestion(offered, true);
							}
						}}
					>
						{offered}
					</span><span class="whitespace-nowrap">
						&NoBreak;<span class="relative inline-block w-6 align-baseline" style="height: 1cap">
							<Button
								variant="ghost"
								icon="icon-[lucide--pencil]"
								label="Edit suggested reply"
								size="sm"
								class="pointer-events-auto absolute top-1/2 left-0 -translate-y-1/2 hover:bg-transparent!"
								onclick={() => takeSuggestion(offered, false)}
							/>
						</span>
					</span>
				</div>
			{/if}
			{#if field}
				<textarea hidden {...field} bind:this={text}></textarea>
			{:else}
				<textarea hidden bind:value bind:this={text}></textarea>
			{/if}
			<div
				class="composer-editor col-start-1 row-start-1 min-w-0"
				style:--rows={rows}
				{@attach attach}
			></div>
		</div>
		{#each problems as problem (problem)}
			<p role="alert" class="px-4 text-sm text-danger">{problem}</p>
		{/each}
		<div class="flex flex-wrap items-center gap-2 px-3 pt-1 pb-3">{@render footer()}</div>
	</fieldset>
</form>

<style>
	.composer-editor :global(.cm-editor) {
		outline: none;
		height: 100%;
	}
	.composer-editor :global(.cm-scroller) {
		font: inherit;
		max-height: calc(var(--spacing) * 80);
		overflow: auto;
	}
	.composer-editor :global(.cm-content) {
		/* Let a long file name truncate inside the line instead of widening the editor. */
		min-width: 0;
		padding: calc(var(--spacing) * 2) calc(var(--spacing) * 4);
		min-height: calc(var(--rows) * 1lh + 1rem);
		caret-color: currentColor;
	}
	.composer-editor :global(.cm-line) {
		padding: 0;
	}
	.composer-editor :global(.cm-content:has(> .cm-line:only-child > br:only-child))::before {
		content: attr(placeholder);
		color: var(--color-faint);
		position: absolute;
		pointer-events: none;
	}
</style>
