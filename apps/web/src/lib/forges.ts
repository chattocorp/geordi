const NAMES: Record<string, string> = {
	github: 'GitHub',
	gitlab: 'GitLab',
	forgejo: 'Forgejo',
	gitea: 'Gitea',
	bitbucket: 'Bitbucket'
};

/** What an upstream forge is called, by the kind `forges` gives it (`github`, …). */
export const forgeName = (forge: string | undefined) => (forge && NAMES[forge]) || 'the forge';
