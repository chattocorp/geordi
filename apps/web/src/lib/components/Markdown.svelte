<script lang="ts">
	import { pullTitles } from '@geordi/ui/references';
	const pulls = pullTitles();
	import { decorateReferences } from '#lib/ui/reference-icons.ts';
	import PillButton from '@geordi/ui/Pill.svelte';
	import type { Pill } from '@geordi/ui/pills';
	import type { Attachment } from 'svelte/attachments';
	import { opensInDefaultApp } from '@geordi/protocol';
	import { changedFiles } from '#lib/changedFiles.ts';
	import { drawDiagrams } from '#lib/diagrams.ts';
	import { changedFileIn, isPage, renderMarkdown } from '#lib/markdown.ts';
	import { contextMenu, type MenuItem } from '#lib/ui/menu.svelte.ts';
	import ImageViewer from '#lib/ui/ImageViewer.svelte';
	import SoundPlayer from '#lib/ui/SoundPlayer.svelte';
	import { workLinksContext, workspaceLinksContext } from '#lib/workspace-links.ts';
	import { mount, unmount, type Snippet } from 'svelte';

	/** `pictures` is where the pictures of the workspace this was written in are served. */
	let {
		fileLinks,
		text,
		pills,
		mentions,
		header,
		footer,
		pullRepo,
		agentDirectives = false,
		dimmed = false,
		preserveLineBreaks = false,
		pictures,
		onrun,
		documentPath
	}: {
		fileLinks?: ReturnType<typeof changedFiles> | null;
		text: string;
		pills?: Pill[];
		mentions?: string[];
		header?: Snippet<[remainingMentions: string[]]>;
		footer?: Snippet<[inlinePulls: ReadonlySet<string>]>;
		pullRepo?: string;
		agentDirectives?: boolean;
		dimmed?: boolean;
		preserveLineBreaks?: boolean;
		pictures?: string;
		onrun?: (command: string) => void;
		documentPath?: string;
	} = $props();

	const inherited = changedFiles();
	const files = $derived(fileLinks === undefined ? inherited : (fileLinks ?? undefined));
	const workspaces = workspaceLinksContext();
	const work = workLinksContext();
	let content = $state<HTMLElement>();
	let viewing = $state<{ src: string; alt: string } | null>(null);
	const { html, remainingMentions, inlinePulls } = $derived.by(() => {
		const pings = mentions?.length ? { names: mentions, inline: new Set<string>() } : undefined;
		const inlinePulls = footer ? new Set<string>() : undefined;
		const context = work?.();
		const html = renderMarkdown(text, {
			work: context?.links,
			pullRepo: pullRepo ?? context?.repoId,
			inlinePulls,
			canRun: !!onrun,
			pills,
			mentions: pings,
			agentDirectives,
			preserveLineBreaks,
			documentPath,
			pictures,
			root: files?.root,
			file: files && ((code) => changedFileIn(code, files.paths, files.root)),
			workspaces: workspaces?.()
		});
		return {
			html,
			inlinePulls,
			remainingMentions: pings?.names.filter((name) => !pings.inline.has(name)) ?? []
		};
	});

	$effect(() => {
		void html;
		if (content) return decorateReferences(content, pulls?.());
	});
	$effect(() => {
		void html;
		if (!content || !pills?.length) return;
		const references = pills;
		const buttons = [...content.querySelectorAll<HTMLElement>('[data-pill]')].map(
			(target, index) => {
				const { kind, from, to } = references[index];
				return mount(PillButton, { target, props: { pulls, kind, text: text.slice(from, to) } });
			}
		);
		return () => buttons.forEach((button) => void unmount(button));
	});
	// Diagrams are drawn anew whenever the text changes: Pele takes a fraction of a millisecond
	$effect(() => {
		void html;
		if (content) return drawDiagrams(content);
	});

	// A sound the agent shows gets a player where it is named (see markdown.ts); one that
	// cannot be had leaves its path, as a missing picture does
	$effect(() => {
		void html;
		if (!content) return;
		const players = [...content.querySelectorAll<HTMLElement>('[data-sound]')].map((place) =>
			mount(SoundPlayer, {
				target: place,
				props: {
					src: place.dataset.sound!,
					label: place.dataset.label!,
					download: place.dataset.soundPath!.split('/').pop(),
					onreveal: files?.reveal && (() => files.reveal!(place.dataset.soundPath!)),
					onfail: () => {
						const path = document.createElement('code');
						path.textContent = place.dataset.soundPath!;
						place.replaceWith(path);
					}
				}
			})
		);
		return () => players.forEach((player) => void unmount(player));
	});

	// A path that may be a file or directory (`data-path`) becomes a button once the daemon
	// says it is one, so that what is neither stays plain code: a file opens in a tab of its
	// own, a directory in the file manager
	$effect(() => {
		void html;
		const kindOf = files?.kindOf;
		if (!content || !kindOf) return;
		for (const mark of content.querySelectorAll<HTMLElement>('[data-path]')) {
			const { path, line } = mark.dataset as { path: string; line?: string };
			delete mark.dataset.path;
			delete mark.dataset.line;
			void kindOf(path).then((kind) => {
				if (!kind || !mark.isConnected) return;
				const button = document.createElement('button');
				button.type = 'button';
				if (kind === 'folder') {
					button.dataset.folder = path;
					button.title = 'Open this folder';
				} else {
					button.dataset.source = path;
					if (line) button.dataset.line = line;
					button.title = 'Open this file';
				}
				mark.replaceWith(button);
				button.append(mark);
			});
		}
		// A link says nothing of what it leads to: one to a directory opens as a directory
		for (const link of content.querySelectorAll<HTMLElement>(
			'button[data-source]:not([data-line]), button[data-file]'
		)) {
			const path = link.dataset.source ?? link.dataset.file!;
			if (files.paths.has(path)) continue;
			void kindOf(path).then((kind) => {
				if (kind !== 'folder') return;
				delete link.dataset.source;
				delete link.dataset.file;
				link.dataset.folder = path;
				link.title ||= 'Open this folder';
			});
		}
	});

	/** What a button made of a file or directory leads to, and how it opens. */
	function linked(target: Element) {
		const data = target.closest<HTMLElement>(
			'button[data-source], button[data-folder], button[data-file]'
		)?.dataset;
		if (!data || !files) return;
		const { source, folder, file, line, fragment } = data;
		if (source)
			return {
				path: source,
				fragment,
				open: () => files.openSource(source, line ? Number(line) : undefined)
			};
		if (folder) return { path: folder, folder: true, open: () => files.openFolder?.(folder) };
		if (file) return { path: file, fragment, open: () => files.open(file) };
	}

	function linkMenu(event: MouseEvent): MenuItem[] {
		const link = event.target instanceof Element && linked(event.target);
		if (!link || !files) return [];
		const { path, folder, fragment, open } = link;
		const { root, download, reveal, openPage, openFile } = files;
		const items: MenuItem[] = [
			{ label: 'Open', icon: 'icon-[lucide--external-link]', onselect: open }
		];
		if (openPage && !folder && isPage(path))
			items.push({
				label: 'Open in browser',
				icon: 'icon-[lucide--globe]',
				onselect: () => openPage(path, fragment)
			});
		// only in the desktop app: in a browser, the machine it opens on may be another one
		if (openFile && !folder && opensInDefaultApp(path) && 'geordiDesktop' in globalThis)
			items.push({
				label: 'Open in default app',
				icon: 'icon-[lucide--app-window]',
				onselect: () => openFile(path)
			});
		if (root)
			items.push({
				label: 'Copy path',
				icon: 'icon-[lucide--link]',
				onselect: () => void navigator.clipboard.writeText(path === '.' ? root : `${root}/${path}`)
			});
		if (reveal)
			items.push({
				label: 'Show in Finder',
				icon: 'icon-[lucide--folder-open]',
				onselect: () => reveal(path)
			});
		if (download && !folder)
			items.push({
				label: 'Download',
				icon: 'icon-[lucide--download]',
				onselect: () => download(path)
			});
		return items;
	}

	/**
	 * Clicks on what `renderMarkdown` made a button: a code block's copy button, a changed
	 * file's name, which opens its diff, another file's, which opens it, a directory's, which opens it in the file manager, and a picture, which opens in the viewer (with a
	 * modifier key, its link opens it on its own instead), as a drawn SVG does.
	 */
	const buttons: Attachment<HTMLElement> = (node) => {
		const onclick = async (event: MouseEvent) => {
			const target = event.target as Element;
			const pull = target.closest<HTMLAnchorElement>('a[data-work-pull]')?.dataset.workPull;
			if (pull && work) {
				if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
					return;
				event.preventDefault();
				return work().links?.open(pull);
			}
			if (target instanceof HTMLImageElement && target.dataset.svg !== undefined) {
				viewing = { src: target.src, alt: target.alt };
				return;
			}
			if (target instanceof HTMLImageElement && target.dataset.picture !== undefined) {
				if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
				event.preventDefault();
				viewing = { src: target.src, alt: target.alt };
				return;
			}
			const link = linked(target);
			if (link) return link.open();
			const button = target.closest<HTMLElement>('button[data-copy], button[data-run]');
			if (!button) return;
			const code = button.parentElement?.querySelector('pre')?.textContent;
			if (code == null) return;
			if (button.hasAttribute('data-run')) return onrun?.(code);
			await navigator.clipboard.writeText(code);
			button.dataset.copied = '';
			setTimeout(() => delete button.dataset.copied, 1500);
		};
		node.addEventListener('click', onclick);
		return () => node.removeEventListener('click', onclick);
	};

	/** A picture that cannot be had (no such file, not a picture) leaves its path, as written. */
	const missingPictures: Attachment<HTMLElement> = (node) => {
		const onerror = (event: Event) => {
			const picture = event.target as HTMLElement;
			if (picture.dataset.picture === undefined) return;
			const path = document.createElement('code');
			path.textContent = picture.dataset.picture;
			(picture.closest('a') ?? picture).replaceWith(path);
		};
		// `error` does not bubble: caught on its way down
		node.addEventListener('error', onerror, true);
		return () => node.removeEventListener('error', onerror, true);
	};
</script>

{@render header?.(remainingMentions)}
<div
	class="prose max-w-none prose-pre:rounded-control"
	class:opacity-75={dimmed}
	bind:this={content}
	{@attach buttons}
	{@attach contextMenu(linkMenu)}
	{@attach missingPictures}
>
	<!-- eslint-disable-next-line svelte/no-at-html-tags -- markdown-it escapes raw HTML -->
	{@html html}
</div>
{#if inlinePulls}{@render footer?.(inlinePulls)}{/if}

{#if viewing}<ImageViewer {...viewing} onclose={() => (viewing = null)} />{/if}
