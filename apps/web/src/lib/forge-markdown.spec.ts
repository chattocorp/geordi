import { describe, expect, it } from 'vitest';
import { fromForge } from './forge-markdown.ts';
import { renderMarkdown } from './markdown.ts';

describe('fromForge', () => {
	it('makes pictures links to them, never pictures loaded from the web', () => {
		const text = fromForge(
			'Look: <img width="1258" alt="image" src="https://github.com/user-attachments/assets/1" />'
		);
		expect(text).toBe('Look: ![Picture](https://github.com/user-attachments/assets/1)');
		const html = renderMarkdown(text);
		expect(html).not.toContain('<img');
		expect(html).toContain('href="https://github.com/user-attachments/assets/1"');
		expect(fromForge('<img alt="Before" src="https://x.test/a.png">')).toBe(
			'![Before](https://x.test/a.png)'
		);
		expect(fromForge('<img src="javascript:alert(1)">')).toBe('');
	});

	it('drops comments and layout, and keeps links, line breaks and summaries', () => {
		expect(fromForge('<!-- template -->\nA<br>B')).toBe('\nA  \nB');
		expect(fromForge('<p align="center"><a href="https://x.test">Site</a></p>')).toBe(
			'[Site](https://x.test)'
		);
		expect(fromForge('<details><summary>Logs</summary>\n\nlines</details>')).toBe(
			'**Logs**\n\n\n\nlines'
		);
	});

	it('leaves code blocks as they are', () => {
		const code = '```html\n<img src="https://x.test/a.png">\n<!-- kept -->\n```';
		expect(fromForge(`<br>\n${code}\n<br>`)).toBe(`  \n\n${code}\n  \n`);
	});
});
