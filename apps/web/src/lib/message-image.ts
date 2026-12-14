import { MAX_IMAGE_BYTES } from '@geordi/protocol';

/** Keep originals that fit. Larger images become stills, including animated files. */
export async function imageForUpload(file: File): Promise<Blob> {
	if (file.size <= MAX_IMAGE_BYTES) return file;

	let image: ImageBitmap | undefined;
	try {
		image = await createImageBitmap(file);
		const canvas = new OffscreenCanvas(1, 1);
		const context = canvas.getContext('2d');
		if (!context) throw new Error('Canvas unavailable');

		// Estimate by pixel count, then check the actual encoded size. Always
		// draw from the original so retries don't compound the loss of detail.
		let scale = 1;
		let bytes = file.size;
		for (;;) {
			scale *= Math.min(0.95, Math.sqrt(MAX_IMAGE_BYTES / bytes));
			canvas.width = Math.max(1, Math.floor(image.width * scale));
			canvas.height = Math.max(1, Math.floor(image.height * scale));
			context.imageSmoothingQuality = 'high';
			context.drawImage(image, 0, 0, canvas.width, canvas.height);
			const result = await canvas.convertToBlob({ type: file.type, quality: 0.92 });
			if (result.size <= MAX_IMAGE_BYTES) return result;
			bytes = result.size;
		}
	} catch (cause) {
		throw new Error(`Could not resize ${file.name}. Choose an image up to 5 MB.`, { cause });
	} finally {
		image?.close();
	}
}
