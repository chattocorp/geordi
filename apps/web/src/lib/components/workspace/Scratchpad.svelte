<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import Button from '@geordi/ui/Button.svelte';
	import MarkdownEditor from '#lib/ui/MarkdownEditor.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { problemOf } from '#lib/problem.ts';

	type Props = {
		workspaceId?: string;
		text: string | null;
		onsave: (
			text: string,
			expected: string | null
		) => Promise<void | null | { conflict: string | null }>;
	};
	let { workspaceId, text, onsave }: Props = $props();

	// Keep an unresolved edit in this window even if the tab closes during a save.
	const key = untrack(() => workspaceId && 'geordi:scratchpad-draft:' + workspaceId);
	function recover(): { draft: string; base: string | null } | undefined {
		try {
			const saved = key && JSON.parse(sessionStorage.getItem(key) ?? 'null');
			if (
				typeof saved?.draft === 'string' &&
				(saved.base === null || typeof saved.base === 'string')
			)
				return saved;
		} catch {
			/* Storage is optional. */
		}
	}
	const PAUSE = 800;
	const saved = recover();
	let base = untrack(() => (saved ? saved.base : text));
	let draft = $state(untrack(() => saved?.draft ?? text ?? ''));
	let dirty = !!saved;
	let conflict = $state<string | null>();
	let problem = $state<string>();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let saving = $state(false);
	let queued = false;
	let sent: string[] = [];
	let stored: string | undefined;
	function remember() {
		if (!key) return;
		try {
			if (dirty) {
				stored = JSON.stringify({ draft, base });
				sessionStorage.setItem(key, stored);
			} else if (sessionStorage.getItem(key) === stored) sessionStorage.removeItem(key);
		} catch {
			/* The editor still holds the draft. */
		}
	}

	// Watch only the file. A late echo of a previous save must not rewind the editor.
	$effect(() => {
		const file = text;
		untrack(() => {
			if (file !== null && sent.includes(file)) {
				sent = sent.slice(sent.indexOf(file) + 1);
				return;
			}
			if (dirty) {
				if (file !== base || conflict !== undefined) conflict = file;
				return;
			}
			sent = [];
			base = file;
			draft = file ?? '';
		});
	});
	if (saved) {
		stored = JSON.stringify(saved);
		if (untrack(() => text) === saved.draft) {
			base = saved.draft;
			dirty = false;
			remember();
		} else if (untrack(() => text) === base) timer = setTimeout(save, PAUSE);
	}

	export function markdown() {
		return draft;
	}

	function edited(value: string) {
		draft = value;
		dirty = true;
		clearTimeout(timer);
		if (conflict === undefined) timer = setTimeout(save, PAUSE);
	}
	async function save() {
		clearTimeout(timer);
		if (!dirty || conflict !== undefined) return;
		if (saving) {
			queued = true;
			return;
		}
		saving = true;
		const value = draft;
		sent.push(value);
		try {
			const result = await onsave(value, base);
			problem = undefined;
			if (result) {
				sent = [];
				conflict = result.conflict;
			} else {
				base = value;
				dirty = draft !== value || conflict !== undefined;
			}
		} catch (error) {
			sent = [];
			problem = problemOf(error, 'Could not save your notes');
		} finally {
			saving = false;
			remember();
			if (queued) {
				queued = false;
				void save();
			}
		}
	}
	function resolve(useDraft: boolean) {
		if (conflict === undefined) return;
		base = conflict;
		conflict = undefined;
		sent = [];
		if (useDraft) void save();
		else {
			draft = base ?? '';
			dirty = false;
			problem = undefined;
			remember();
		}
	}
	function leave() {
		remember();
		void save();
	}
	onDestroy(leave);
</script>

<svelte:window onpagehide={leave} />

<div class="flex min-h-0 flex-1 flex-col" onfocusout={save}>
	{#if conflict !== undefined}
		<div
			role="alert"
			class="m-2 flex max-h-1/2 flex-col gap-2 overflow-auto rounded-control bg-sunken p-3 text-sm"
		>
			<p class="font-medium">The scratchpad changed elsewhere. Autosave is paused.</p>
			<div class="min-h-12 overflow-auto">
				<p class="label">On disk</p>
				<p class="wrap-anywhere whitespace-pre-wrap text-prose">
					{conflict === null ? 'The file was deleted.' : conflict || 'The file is empty.'}
				</p>
			</div>
			<div class="flex flex-wrap gap-2">
				<Button variant="soft" disabled={saving} onclick={() => resolve(false)}>
					Discard draft
				</Button>
				<Button variant="soft" disabled={saving} onclick={() => resolve(true)}>
					{conflict === null ? 'Recreate file' : 'Replace file'}
				</Button>
			</div>
		</div>
		<p class="px-4 label">Your draft</p>
	{:else if problem}
		<div class="px-2 pt-2"><Notice>{problem}</Notice></div>
	{/if}
	<MarkdownEditor
		value={draft}
		onchange={edited}
		label="Scratchpad"
		placeholder="Notes, todos, anything worth keeping beside the work…"
	/>
</div>
