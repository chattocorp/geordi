// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		interface PageState {
			/** How many steps back the chat is, under the threads and conversations opened over it. */
			overlays?: number;
		}
		// interface Platform {}
	}
}

export {};
