/**
 * What may be opened in the machine's default app: documents and media, which only show
 * something. Agents choose what they link to, and opening a file can run it, so anything not
 * listed is refused: scripts, apps and links, office formats that can hold macros (OpenDocument too), and web
 * pages and SVGs, which can run scripts.
 */
const EXTENSIONS = new Set(
	[
		'png jpg jpeg gif webp avif heic heif bmp tif tiff ico',
		'pdf rtf docx xlsx pptx csv tsv txt md markdown log',
		'wav mp3 ogg oga opus flac m4a aac aif aiff',
		'mp4 m4v mov webm mkv avi mpg mpeg ogv'
	].flatMap((list) => list.split(' '))
);

/** Whether a file may be opened in the default app, going by its name. The daemon checks more. */
export function opensInDefaultApp(path: string): boolean {
	// (a name before the dot: `.txt` has no extension, and opens as a program if it is one)
	const extension = /[^/\\]\.([a-z0-9]+)$/i.exec(path)?.[1];
	return !!extension && EXTENSIONS.has(extension.toLowerCase());
}
