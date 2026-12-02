import { defineParams } from '@sveltejs/kit/params';

/** Route parameter matchers (`[kind=thread]`). */
export const params = defineParams({
	/** What a repository's issue or pull request pages are under. */
	thread: (param) => (param === 'pulls' || param === 'issues' ? param : undefined)
});
