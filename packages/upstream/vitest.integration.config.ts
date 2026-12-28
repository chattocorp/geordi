import { defineConfig } from 'vitest/config';

/** Tests against a real forge in a container (`pnpm test:forgejo`): they need Docker, so `pnpm test` leaves them out by their name. */
export default defineConfig({
	test: {
		include: ['integration/**/*.integration.ts'],
		testTimeout: 30_000,
		hookTimeout: 300_000
	}
});
