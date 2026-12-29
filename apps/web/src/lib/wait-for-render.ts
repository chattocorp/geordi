import { waitFor } from 'storybook/test';

// On a cold browser, the editor and syntax highlighter load on first use.
// Wait for their output, leaving ordinary interactions on Storybook's default.
export function waitForRender(assertion: () => void | Promise<unknown>) {
	return waitFor(assertion, { timeout: 8000 });
}
