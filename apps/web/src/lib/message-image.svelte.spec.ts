import { expect, test } from 'vitest';
import { MAX_IMAGE_BYTES, imageTypeOf } from '@geordi/protocol';
import { imageForUpload } from './message-image.ts';

test('leaves files at the upload limit untouched', async () => {
	const file = new File([new Uint8Array(MAX_IMAGE_BYTES)], 'original.gif', { type: 'image/gif' });
	expect(await imageForUpload(file)).toBe(file);
});

test('scales a large paste to fit while keeping its proportions', async () => {
	const canvas = new OffscreenCanvas(2048, 1024);
	const context = canvas.getContext('2d')!;
	const pixels = context.createImageData(canvas.width, canvas.height);
	// Noise keeps the PNG above the limit even after compression.
	for (let i = 0; i < pixels.data.length; i += 65536) {
		crypto.getRandomValues(pixels.data.subarray(i, i + 65536));
	}
	context.putImageData(pixels, 0, 0);
	const png = await canvas.convertToBlob();
	expect(png.size).toBeGreaterThan(MAX_IMAGE_BYTES);

	const result = await imageForUpload(new File([png], 'paste.png', { type: png.type }));
	expect(result.size).toBeLessThanOrEqual(MAX_IMAGE_BYTES);
	expect(imageTypeOf(new Uint8Array(await result.arrayBuffer()))).toBe('image/png');
	const image = await createImageBitmap(result);
	expect(image.width).toBeLessThan(canvas.width);
	expect(Math.abs(image.width - 2 * image.height)).toBeLessThanOrEqual(1);
	image.close();
});

test('reports an unreadable oversized file by name', async () => {
	const file = new File([new Uint8Array(MAX_IMAGE_BYTES + 1)], 'broken.png', { type: 'image/png' });
	await expect(imageForUpload(file)).rejects.toThrow('Could not resize broken.png');
});
