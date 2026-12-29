import { resolve } from 'node:path';
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import tailwindcss from '@tailwindcss/vite';
import { playwright } from '@vitest/browser-playwright';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { unreleased } from './unreleased.ts';

// Browser fixtures have no daemon or image store. Native image requests bypass
// window.fetch mocks and would otherwise run SvelteKit's server in Vitest.
const fixtureImages: Plugin = {
	name: 'geordi-browser-fixture-images',
	enforce: 'pre',
	configureServer(server) {
		server.middlewares.use((request, response, next) => {
			if (request.method !== 'GET') return next();
			const path = request.url?.split('?')[0] ?? '';
			if (/^\/(repos\/[^/]+\/icon|workspaces\/[^/]+\/picture)$/.test(path)) {
				// Exercise the fallback for unavailable repository and worktree pictures.
				response.writeHead(204).end();
			} else if (/^\/images\/(photo|image-\d+)$/.test(path)) {
				response.writeHead(200, { 'Content-Type': 'image/svg+xml' });
				response.end('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
			} else next();
		});
	}
};

export default defineConfig({
	define: {
		'import.meta.env.GEORDI_UNRELEASED_NOTES': JSON.stringify(
			process.env.GEORDI_RELEASE_BUILD === '1'
				? ''
				: unreleased(resolve(import.meta.dirname, '../..'))
		)
	},
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true,
				experimental: { async: true }
			},
			adapter: adapter(),
			// Agent output is untrusted: never load images from other origins (data exfiltration).
			csp: { directives: { 'img-src': ['self', 'data:'] } },
			experimental: { remoteFunctions: true }
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			},
			{
				// What only runs in a browser: runes' effects, components' modules (`*.svelte.spec.ts`).
				extends: './vite.config.ts',
				plugins: [fixtureImages],
				test: {
					name: 'client',
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					browser: {
						enabled: true,
						headless: true,
						provider: playwright({ launchOptions: { args: ['--disable-audio-output'] } }),
						instances: [{ browser: 'chromium' }]
					}
				}
			},
			{
				// Every story is also a test: it must render (in a real browser) without errors.
				extends: true,
				// Prebundle lazy imports so a cold cache cannot reload stories during a test.
				optimizeDeps: {
					include: [
						'@tiptap/core',
						'@tiptap/extension-list',
						'@tiptap/extension-table',
						'@tiptap/extensions',
						'@tiptap/markdown',
						'@tiptap/pm/state',
						'@tiptap/starter-kit',
						'@pierre/diffs',
						'@xterm/xterm',
						'@xterm/addon-fit',
						'@xterm/addon-web-links',
						'pele/lazy'
					]
				},
				plugins: [fixtureImages, storybookTest({ configDir: `${import.meta.dirname}/.storybook` })],
				test: {
					name: 'storybook',
					// After the other projects: beside a second browser that loads every story, each
					// real click in the `client` tests took seconds on CI, up to their timeout.
					sequence: { groupOrder: 1 },
					// Stories render; they don't need to assert anything themselves.
					expect: { requireAssertions: false },
					browser: {
						enabled: true,
						headless: true,
						// Use Chromium's virtual output so macOS does not prompt for the microphone.
						provider: playwright({ launchOptions: { args: ['--disable-audio-output'] } }),
						instances: [{ browser: 'chromium' }]
					}
				}
			}
		]
	}
});
