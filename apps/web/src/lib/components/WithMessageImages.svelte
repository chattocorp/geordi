<script lang="ts">
	import type { Pill } from '@geordi/ui/pills';
	import { resolve } from '$app/paths';
	import type { Snippet } from 'svelte';
	import type { HTMLFormAttributes, HTMLInputAttributes } from 'svelte/elements';
	import { createAttachmentKey, type Attachment } from 'svelte/attachments';
	import { IMAGE_TYPES, MAX_IMAGES } from '@geordi/protocol';
	import { imageForUpload } from '#lib/message-image.ts';
	import ImageAttachments from '#lib/ui/ImageAttachments.svelte';

	let {
		form,
		imageField,
		disabled = false,
		allowEmpty = false,
		images = $bindable([]),
		children
	}: {
		form: HTMLFormAttributes;
		imageField: HTMLInputAttributes;
		allowEmpty?: boolean;
		disabled?: boolean;
		images?: string[];
		children: Snippet<
			[
				props: {
					form: HTMLFormAttributes;
					attachments: Snippet;
					onpaste: (event: ClipboardEvent) => void;
				},
				hasImages: boolean
			]
		>;
	} = $props();
	const imageKey = createAttachmentKey();

	let uploading = $state(false);
	let dropping = $state(false);
	let imageProblem = $state('');
	let text: HTMLTextAreaElement | null = null;

	async function addImages(files: File[]) {
		if (disabled || uploading || !files.length) return;
		imageProblem = '';
		if (images.length + files.length > MAX_IMAGES) {
			imageProblem = `Add up to ${MAX_IMAGES} images per message`;
			return;
		}
		if (files.some((file) => !isImage(file) || !file.size)) {
			imageProblem = 'Choose PNG, JPEG, WebP or GIF images';
			return;
		}
		uploading = true;
		try {
			for (const file of files) {
				const response = await fetch(resolve('/images'), {
					method: 'POST',
					body: await imageForUpload(file)
				});
				if (!response.ok) throw new Error(`Could not add ${file.name}. Try again.`);
				const { id } = (await response.json()) as { id: string };
				images = [...images, id];
			}
		} catch (cause) {
			imageProblem = cause instanceof Error ? cause.message : 'Could not add the image. Try again.';
		} finally {
			uploading = false;
		}
	}

	const isImage = (file: File) => IMAGE_TYPES.includes(file.type as (typeof IMAGE_TYPES)[number]);

	/** Where a dropped file is on disk: only the desktop app can say. */
	const pathOf = (file: File) =>
		(
			window as { geordiDesktop?: { pathOf?: (file: File) => string | null } }
		).geordiDesktop?.pathOf?.(file) ?? null;

	function receive(data: DataTransfer) {
		const files = [...data.files];
		const pills: Pill[] = [];
		let words = '';
		for (const item of data.items) {
			if (item.kind !== 'file' || item.type.startsWith('image/')) continue;
			const file = item.getAsFile();
			const path = file && pathOf(file);
			if (!path) continue;
			if (words) words += ' ';
			const from = words.length;
			words += /\s/.test(path) ? JSON.stringify(path) : path;
			pills.push({
				from,
				to: words.length,
				kind: item.webkitGetAsEntry?.()?.isDirectory ? 'folder' : 'file'
			});
		}
		if (words)
			text?.form?.dispatchEvent(
				new CustomEvent('composerpaths', { detail: { text: words, pills } })
			);
		const images = files.filter((file) => file.type.startsWith('image/'));
		if (images.length) void addImages(images);
		return !!words || !!images.length;
	}
	function paste(event: ClipboardEvent) {
		if (disabled || uploading || !event.clipboardData) return;
		if (receive(event.clipboardData)) event.preventDefault();
	}
	const manageImages: Attachment<HTMLFormElement> = (node) => {
		text = node.querySelector('textarea');
		const reset = () => {
			images = [];
			imageProblem = '';
		};
		// (the text stays open while images upload: sending waits for them instead)
		const submit = (event: SubmitEvent) => {
			if (uploading || disabled || (!allowEmpty && !images.length && !text?.value.trim())) {
				event.preventDefault();
				event.stopImmediatePropagation();
			}
		};
		// images dropped anywhere on the composer are attached, like pasted ones
		let depth = 0; // (entering a child leaves its parent: count, so the hint doesn't flicker)
		const carriesFiles = (event: DragEvent) =>
			!disabled && !uploading && !!event.dataTransfer?.types.includes('Files');
		const enter = (event: DragEvent) => {
			if (!carriesFiles(event)) return;
			depth++;
			dropping = true;
		};
		const over = (event: DragEvent) => {
			if (!carriesFiles(event)) return;
			event.preventDefault(); // (or the browser opens the file instead)
			event.dataTransfer!.dropEffect = 'copy';
		};
		const leave = (event: DragEvent) => {
			if (!carriesFiles(event)) return;
			depth = Math.max(0, depth - 1);
			dropping = depth > 0;
		};
		const drop = (event: DragEvent) => {
			depth = 0;
			dropping = false;
			if (!event.dataTransfer?.files.length) return;
			event.preventDefault();
			if (disabled || uploading) return;
			if (!receive(event.dataTransfer)) imageProblem = 'Drop images here or paste a file path';
			node.querySelector<HTMLElement>('.cm-content')?.focus();
		};
		node.addEventListener('submit', submit, true);
		node.addEventListener('reset', reset);
		node.addEventListener('dragenter', enter);
		node.addEventListener('dragover', over);
		node.addEventListener('dragleave', leave);
		node.addEventListener('drop', drop, true);
		return () => {
			node.removeEventListener('submit', submit, true);
			node.removeEventListener('reset', reset);
			node.removeEventListener('dragenter', enter);
			node.removeEventListener('dragover', over);
			node.removeEventListener('dragleave', leave);
			node.removeEventListener('drop', drop, true);
		};
	};
</script>

{#snippet attachments()}
	<input {...imageField} type="hidden" value={JSON.stringify(images)} />
	<ImageAttachments
		images={images.map((id, index) => ({
			id,
			src: resolve('/images/[id]', { id }),
			alt: `Attached image ${index + 1}`
		}))}
		onremove={(id) => (images = images.filter((image) => image !== id))}
	/>

	{#if uploading}<p class="px-4 text-sm text-muted" role="status">Adding images…</p>{/if}
	{#if imageProblem}<p class="px-4 text-sm text-danger" role="alert">{imageProblem}</p>{/if}
{/snippet}

{@render children(
	{
		form: {
			...form,
			'data-dropping': dropping || undefined,
			[imageKey]: manageImages
		} as HTMLFormAttributes,
		onpaste: paste,
		attachments
	},
	uploading || images.length > 0
)}
