<script lang="ts">
	// For stories: Markdown as a conversation shows it, with workspaces to link to
	import Markdown from './Markdown.svelte';
	import { providePullTitles } from '@geordi/ui/references';
	import {
		pullTitlesFor,
		setWorkspaceLinks,
		workspaceLinks,
		type ReferencePull
	} from '#lib/workspace-links.ts';

	let { text, pulls = [] }: { text: string; pulls?: ReferencePull[] } = $props();

	const links = workspaceLinks(
		[
			{ id: 'here', repoId: 'geordi', branch: 'geordi/here', pull: null },
			{
				id: 'login',
				repoId: 'geordi',
				branch: 'geordi/fix-login-redirect',
				pull: { number: '451', url: 'https://github.com/hmans/geordi/pull/451' }
			}
		],
		'here'
	);
	setWorkspaceLinks(() => links);
	const titles = $derived(pullTitlesFor(pulls));
	providePullTitles(() => titles);
</script>

<Markdown {text} />
