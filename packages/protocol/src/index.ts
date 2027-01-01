export {
	IMAGE_TYPES,
	MAX_IMAGE_BYTES,
	MAX_IMAGES,
	imageTypeOf,
	pictureTypeOf,
	type ImageType,
	type MessageImage,
	type Picture,
	type PictureType
} from './images.ts';
import type { MessageImage, Picture } from './images.ts';
export { SOUND_TYPES, soundTypeOf, type Sound, type SoundType } from './sounds.ts';
export { opensInDefaultApp } from './default-app.ts';
export { terminalText } from './terminal.ts';
import type { Sound } from './sounds.ts';
/**
 * Messages exchanged between the forge (apps/web) and daemons (apps/daemon).
 * The daemon connects to the forge over a WebSocket; each frame is one JSON message.
 * Both sides authenticate before anything else is exchanged (see `./auth.ts`). See ADR-002.
 */
export const PROTOCOL_VERSION = 58;
export const ARCHIVE_CHANGED =
	'The worktree has new uncommitted or untracked changes. Review them before archiving.';
/** A first search can include a cold scan of a large checkout. */
export const FILE_SEARCH_TIMEOUT_MS = 120_000;

/**
 * Whether a code block may be run as it is shown (FDR-020): not if it holds characters that
 * are not seen, or that change what is seen (control and escape characters, direction marks,
 * zero-width ones), since what runs would then not be what the person read.
 */
export const runsAsShown = (text: string): boolean => !/[^\P{C}\n\t]|[\u2028\u2029]/u.test(text);

export const AGENTS = ['claude', 'codex', 'opencode'] as const;
export type Agent = (typeof AGENTS)[number];
/** What an agent is called where Geordi speaks of it: never by the name of its ACP wrapper. */
export const AGENT_NAMES: Record<Agent, string> = {
	claude: 'Claude',
	codex: 'Codex',
	opencode: 'OpenCode'
};
export const stoppedUnexpectedly = (agent: Agent) => `${AGENT_NAMES[agent]} stopped unexpectedly`;

/**
 * What Codex and its ACP wrapper say when the person has to sign in: no login at all, one
 * that expired or was revoked, one that could not be renewed. Each in full where the words
 * alone could be about something else, such as an MCP server's sign-in.
 */
const SIGNED_OUT = [
	/^authentication required\.?$/i,
	/\baccess token could not be refreshed\b.*\bsign in again\b/is,
	/\byou have been logged out\. please try again\.$/i,
	/^workspace routing discovery unauthorized \(401\)$/i,
	/^selected workspace missing from routing discovery$/i,
	/^workspace routing requires a chatgpt account id$/i
];

/**
 * Whether a turn failed because Codex needs the person to sign in to ChatGPT again
 * (FDR-030), and if so, whether with a hardware key the account asks for. Known by its
 * words: a recorded failure has nothing else, and Codex gives no code for the hardware key.
 */
export function codexLoginNeeded(agent: Agent, error: string): 'login' | 'hardware-key' | null {
	if (agent !== 'codex') return null;
	if (/not authenticated with one of your authorized hardware keys/i.test(error))
		return 'hardware-key';
	const said = error.trim().replace(/^internal error: /i, '');
	return SIGNED_OUT.some((words) => words.test(said)) ? 'login' : null;
}

/**
 * The latest attempt to sign in to Codex anew on the daemon's machine (FDR-030); `null` if
 * there was none since the daemon started, or it was canceled. Live data, and never with an
 * address, a code or a credential in it. `at`: when it ended, in milliseconds since the epoch.
 */
export type CodexLogin =
	| { status: 'waiting'; id: string }
	| { status: 'succeeded'; at: number }
	| { status: 'failed'; at: number; error: string };

/** Executable paths on the agent's machine. An empty path uses auto-detection. */
export type AgentExecutables = Partial<Record<Agent, string>>;

/**
 * How much an agent may do (FDR-017): what its own sandbox and checks allow (`auto`),
 * anything but reach the places macOS guards with privacy prompts (`sandboxed`), or
 * anything at all (`full-access`).
 */
export const PERMISSION_MODES = ['auto', 'sandboxed', 'full-access'] as const;
export type PermissionMode = (typeof PERMISSION_MODES)[number];
/**
 * The mode of a workspace that has not chosen one: sandboxed, where the agent's computer
 * can sandbox it (`Harness.permissionModes`).
 */
export const defaultPermissionMode = (modes: readonly PermissionMode[]): PermissionMode =>
	modes.includes('sandboxed') ? 'sandboxed' : 'full-access';
export const permissionModeOf = (settings: AgentSettings, canSandbox: boolean): PermissionMode =>
	settings.permissionMode ?? (canSandbox ? 'sandboxed' : 'full-access');

/** The settings a workspace sends with each turn. */
export type AgentSettings = {
	/** Existing workspaces can have no recorded permission choice. */
	permissionMode?: PermissionMode;
	/** A model, by the name its CLI knows it by. */
	model?: string;
	/** How hard the model should think; one of the model's `efforts`. */
	effort?: string;
};

export function sameAgentSettings(a: AgentSettings, b: AgentSettings): boolean {
	return a.model === b.model && a.effort === b.effort && a.permissionMode === b.permissionMode;
}

/** The values reported by a session, and the workspace choices it opened with. */
export type SessionModel = {
	requested: Pick<AgentSettings, 'model' | 'effort'>;
	model?: string;
	effort?: string;
};

/**
 * What git accepts as a branch name (`git check-ref-format`), which is a lot: `fix/issue#12`,
 * `release@2`, `grüße`. Not accepted is what could be read as an option or as a revision
 * expression.
 */
export const BRANCH_NAME =
	/^(?![-./])(?!.*(?:\.\.|@\{|\/\/|\/\.|\.lock(?:\/|$)))[^\p{Cc} ~^:?*[\\]+(?<![./])$/u;

/** What model names and effort levels look like. They end up as CLI arguments. */
export const SETTING = /^[A-Za-z0-9][\w.:[\]-]{0,79}$/;

/** Models may include the OpenCode provider prefix. */
export const MODEL_SETTING =
	/^(?=.{1,160}$)[A-Za-z0-9][\w.:[\]-]{0,79}(?:\/[A-Za-z0-9][\w.:[\]-]{0,79})*$/;

export type Model = {
	id: string;
	name: string;
	/** The effort levels it can be asked for, the least first. */
	efforts: string[];
};

/** What one agent CLI on a daemon's machine can be asked to run. */
export type Harness = {
	agent: Agent;
	models: Model[];
	/** The effort levels to offer while no model is chosen. */
	efforts: string[];
	/** The permission modes the agent can run in on its computer: sandboxed only where it can be (FDR-017). */
	permissionModes: PermissionMode[];
};

/**
 * What a daemon answers when asked about a worktree whose directory isn't there: not made
 * yet, or removed behind Geordi's back.
 */
export const NO_WORKTREE = 'This workspace has no worktree';

/**
 * Where a workspace's files are: a worktree, derived from the repository and an ID. That ID
 * is the workspace's own, unless the workspace works in another one's worktree.
 */
export type WorktreeRef = {
	worktreeId: string;
	repoPath: string;
	/** Parent directory for this worktree. Older workspaces use the checkout's basename. */
	worktreeParent?: string;
	/**
	 * The branch the worktree started from, and is compared with until it has a pull request.
	 * Absent for worktrees started from where work in the repository starts.
	 */
	base?: string;
	/**
	 * The branch the worktree is on, as far as the forge knows. Only needed to bring back a
	 * worktree that went missing: one that was continued is no longer on the branch its ID
	 * would say.
	 */
	branch?: string;
};

/** Where an agent started by another agent works: in a worktree of its `own`, or `shared` with its parent. */
export const WORKTREE_MODES = ['own', 'shared'] as const;
export type WorktreeMode = (typeof WORKTREE_MODES)[number];

/** A file that differs from the workspace's base. Line counts are `null` for binary files. */
export type FileChange = {
	path: string;
	/** What became of the file since the workspace branched off, as Git sees it. */
	status: 'added' | 'modified' | 'deleted' | 'renamed';
	/** Where a renamed file was before. */
	from?: string;
	/** Lines added and removed; `null` for a file that isn't text. */
	added: number | null;
	removed: number | null;
	/**
	 * What the file holds now, as a hash (`deleted` for a deleted file): a new one means it
	 * changed. Missing where it could not be told.
	 */
	version?: string;
};

/** Which of the forge's lists of worktrees to watch a `watch` message replaces. */
export type WatchScope = 'open' | 'background';
export type WatchRef = WorktreeRef & { includeLinked?: boolean };

/** Stands in an agent's instructions for its scratchpad's absolute path, which only the daemon knows. */
export const SCRATCHPAD_TOKEN = '$GEORDI_SCRATCHPAD';

/** A file in a worktree's scratch folder, `.context`. */
export type Artifact = {
	/** Relative to the worktree, with `/` between its parts: `.context/shots/a.png`. */
	path: string;
	size: number;
	/** When it was last written, in milliseconds since 1970. */
	modified: number;
};
/** What is in a worktree's scratch folder, newest first. `cut`: there is more than is listed. */
export type Artifacts = { files: Artifact[]; cut: boolean };

/** A literal destination in an agent's worktree command. Never a path to open. */
export type WorktreeHint = { path: string; branch?: string };

/** What a workspace has changed, and how far that has got. */
export type Changes = {
	/**
	 * The branch the worktree is on; `null` if it is on none (a detached HEAD). Not always the
	 * one Geordi made: the agent may rename it, or switch to another.
	 */
	branch: string | null;
	/** The commit the worktree is on. */
	head?: string;
	/** The branch used for the file comparison. */
	comparisonTarget?: string;
	/** Every file that differs from the merge base with that target, committed or not. */
	files: FileChange[];
	/** How many files have changes that are not committed yet. */
	uncommitted: number;
	/** Changes since the worktree's last commit, when requested and the base differs from HEAD. */
	uncommittedFiles?: FileChange[];
	/** How many commits are not on the remote branch yet; `null` if the branch isn't there at all. */
	unpushed: number | null;
	/** Net changes in local commits. Before the first push these start at the branch's fork point. */
	outgoing?: {
		commits: number;
		/** Whether the commit comparison starts at the same commit as the worktree diff. */
		fromFork?: boolean;
		files: (FileChange & { blobs: TurnBlobs })[];
	};
	/**
	 * Whether the branch's own commits are all in the branch it started from by now: its
	 * work was merged there (by the agent that started this one, say), and nothing differs
	 * any more. Not so for a branch nothing was ever committed on.
	 */
	landed: boolean;
	/** Whether HEAD contains commits outside the base branch, including empty commits. */
	unmerged?: boolean;
	/** Known commits in the base branch that this workspace does not contain. */
	incoming?: { branch: string; commits: number } | null;
	/**
	 * The other branches the worktree has been on (FDR-024), the most recent first, by the
	 * name they go by upstream: its agent may have opened pull requests from them. Never the
	 * repository's main branch or the workspace's base. Absent where there are none.
	 */
	branches?: string[];
	/** Linked checkouts confirmed by Git. Geordi does not own these directories. */
	extraWorktrees?: { path: string; branch: string | null; upstream?: string }[];
	/** Other candidate PR heads, including worktrees already removed by the agent. */
	extraBranches?: string[];
	/**
	 * The host of the `origin` remote, where it is on a forge Geordi has no provider for (a
	 * self-hosted Gitea without `FORGES_*` variables, say): no pull requests from here.
	 */
	unknownForge?: string;
};

/** Background rows need to know whether a comparison is empty, without the file lists. */
export type SidebarChanges = Omit<Changes, 'files' | 'uncommittedFiles' | 'outgoing'> & {
	hasFiles: boolean;
	hasOutgoing: boolean;
};

/** A file as the viewer shows it: its text, or a picture or sound in its bytes. */
export type FileContent = string | Picture | Sound;

/**
 * Both versions of a changed file: where the workspace branched off (`old`) and now (`new`),
 * `null` where the file doesn't exist. Whole files rather than a patch, so that a viewer can
 * show more context around a change on demand. `unavailable` says why there is nothing to show.
 */
export type FileVersions =
	{ old: FileContent | null; new: FileContent | null } | { unavailable: string };

export type CheckCounts = { passed: number; failed: number; pending: number; skipped: number };

export type PullCheck = {
	id: string;
	name: string;
	state: 'pending' | 'success' | 'failure' | 'neutral' | 'unknown';
	/** More precise upstream status, such as queued or timed_out. */
	status: string;
	/** Check start time in milliseconds since the Unix epoch, when the forge supplies it. */
	startedAt?: number;
	/** Check completion time in milliseconds since the Unix epoch, when available. */
	completedAt?: number;
	url?: string;
};

export function countChecks(items: Pick<PullCheck, 'state'>[]): CheckCounts {
	const counts = { passed: 0, failed: 0, pending: 0, skipped: 0 };
	for (const { state } of items) {
		if (state === 'success') counts.passed++;
		else if (state === 'failure') counts.failed++;
		else if (state === 'pending') counts.pending++;
		else counts.skipped++;
	}
	return counts;
}

/** A pull request (or merge request, or whatever the forge calls it) for a workspace's branch. */
export type PullRequest = {
	/** Published comparison, independent of the local worktree. Forges can omit individual counts. */
	stats?: { files?: number; additions?: number; deletions?: number; commits?: number };
	body?: string;
	number: string;
	title: string;
	url: string | null;
	state: 'open' | 'closed' | 'merged' | 'unknown';
	draft: boolean;
	autoMerge?: { enabled: boolean; canEnable: boolean; canDisable: boolean };
	/** The last commit included in a merged pull request, when the forge reports it. */
	mergedHead?: string;
	/** When it merged (ISO 8601), when the forge reports it. */
	mergedAt?: string;
	/** The branch it would merge into. */
	base: string | null;
	/** The upstream commits that identify the file comparison. */
	headSha?: string;
	baseSha?: string;
	/** Runs on the same commit that the forge excludes from this pull request's status. */
	otherChecks?: PullCheck[];
	/** All available runs on the head commit when PR membership could not be determined. */
	commitChecks?: PullCheck[];
	/** The pull request's combined checks; `null` if there are none. */
	checks: {
		state: 'pending' | 'success' | 'failure' | 'unknown';
		total: number | null;
		failed: number | null;
		/** The forge allows merging while the remaining checks run. */
		optionalChecksRunning?: boolean;
		/**
		 * How many of them stand how; `skipped` are those that neither passed nor failed.
		 * Absent where the forge only says how they stand overall.
		 */
		counts?: CheckCounts;
		/** Individual checks on the head commit, when requested and available. */
		items?: PullCheck[];
		url: string | null;
	} | null;
	/** Where its reviews stand, the most decisive first; `null` if nobody was asked. */
	review: 'changes_requested' | 'approved' | 'pending' | null;
	/** Whether it conflicts with its base, so cannot be merged as it is. Absent where the forge does not say. */
	conflicts?: boolean;
	/**
	 * What else keeps it from being merged now, where the forge says: `behind` its base, which
	 * the base branch's rules want it up to date with, or those `rules` otherwise (required
	 * checks or reviews still missing). Absent where nothing does, or the forge does not say.
	 */
	blocked?: 'behind' | 'rules';
};

/**
 * How a workspace's branch stands on the forge its repository is hosted on (GitHub, GitLab,
 * …): the repository's `origin` remote.
 */
export type Upstream = {
	/** The kind of forge, e.g. `github`. */
	forge: string;
	/** The repository there, as `owner/name`. */
	repo: string;
	repoUrl: string | null;
	branch: string;
	/** The branch the repository's work goes into, where known. */
	defaultBranch?: string;
	/** The local branch, and when the forge was asked. An answer from before keeps its time. */
	localBranch?: string;
	checkedAt?: number;
	/** How soon to look again: soon while checks run, rarely once the pull request is merged or closed. */
	refreshAfterMs?: number;
	/** Whether the branch has been pushed. */
	pushed: boolean;
	/** The page for opening a pull request for the branch, if the forge has one. */
	createUrl: string | null;
	pull: PullRequest | null;
	/**
	 * The pull requests of the other branches the worktree has been on (`Changes.branches`,
	 * FDR-024), the newest first, each with the branch it is from. Only archiving warns about
	 * them. Absent where there are none.
	 */
	others?: (PullRequest & { branch: string })[];
};

/**
 * Where the branch a worktree is on belongs upstream, as Git has it on the daemon's machine:
 * what the forge needs to ask how it stands there (ADR-018).
 */
export type UpstreamBranch = {
	/** Where the repository's `origin` points. */
	remote: string;
	/** The branch's name here, and the one it goes by upstream. */
	local: string;
	branch: string;
	/** The commit it is at upstream, as last pushed or fetched; `null` if it is not there. */
	sha: string | null;
	/** Git was told which remote it goes to: it may have been upstream though it no longer is. */
	tracked: boolean;
	/** The branch new pull requests go to. */
	defaultBranch: string | null;
};

/**
 * A pull request about to be merged: the commit it is at, the branch it merges into, and
 * the commit that is at (`base`), where the forge says.
 */
export type MergeCandidate = { number: string; head: string; branch: string; base?: string };

/** What a daemon is told of a branch's pull request: what its work is compared with, and whether it landed. */
export type KnownPull = Pick<PullRequest, 'number' | 'state' | 'base' | 'mergedHead'>;

/** Wake often enough to see ten-second deadlines without delaying a whole extra cycle. */
export const UPSTREAM_TICK_MS = 2_000;
export const CI_REFRESH_MS = 10_000;

/** A repository says how Geordi should treat it in this file, at its top level. */
export const CONFIG_FILE = '.geordi.yml';

/**
 * How many ports every workspace has to spare, beside its tasks' own: for agents and
 * terminals to start things on (`GEORDI_PORT`, `GEORDI_PORTS`).
 */
export const SPARE_PORTS = 10;

/** One of a task's ports in a workspace: its name in the file, and its number. */
export type TaskPort = { name: string; port: number };

/**
 * Something a repository can have run or opened for a workspace (FDR-006): a dev server, a
 * database, a desktop app, a game, a page to look at. One with a command runs in a terminal
 * of its own.
 */
export type Task = {
	name: string;
	/** Optional display name; the key remains the task's identity. */
	label?: string;
	/** What it runs; `null` for a task that only opens a link. */
	command: string | null;
	/** Whether a person has agreed to run the command in this repository (`true` without one). */
	approved: boolean;
	/**
	 * Its ports in this workspace, in the order the file names them, for as long as the
	 * workspace lives. Everything in the workspace gets each as `GEORDI_PORT_<NAME>`; the
	 * command also gets the first as `PORT`.
	 * It counts as up once something listens on all of them (at once, without any).
	 */
	ports: TaskPort[];
	/**
	 * Where to look at it, with the workspace's ports filled in; running the task opens it.
	 * Always on this machine.
	 */
	href: string | null;
	/** The tasks that have to be up before this one starts. Stopping one of them stops this one too. */
	needs: string[];
	/** Whether the Run shortcut runs it. */
	default: boolean;
};

/**
 * A command a repository has run in a workspace at a moment of the workspace's life
 * (FDR-006): `setup` when its worktree is made, `teardown` before it is removed.
 */
export type Script = {
	command: string;
	/** Whether a person has agreed to run this command in this repository. */
	approved: boolean;
};

/**
 * The names of the setup and teardown scripts. No task can be called that: the setup runs in
 * a terminal named as a task's would be (`JOB_TERMINAL` + `setup`).
 */
export const SCRIPTS = ['setup', 'teardown'] as const;

/** A part of the repository, as its `.geordi.yml` names it (`sections`): a directory and what it is. */
export type RepoSection = {
	/** From the top of the repository, without a leading or trailing slash. */
	path: string;
	title: string;
	/**
	 * A picture of it, from the top of the repository: the one the file names, else (as the
	 * daemon reports it) the one nearest its directory, where it has one.
	 */
	icon?: string;
};

/**
 * An agent a repository describes (`agents`, FDR-026): a role, with the agent, model and
 * effort it runs with. Its `name` is the key in the file, and what it is asked for by.
 */
export type Preset = {
	name: string;
	label: string;
	/** One line: what it is for, and when to use it. What coordinating agents choose by. */
	description: string;
	agent: Agent;
	/** The CLI's default, where it names none. */
	model?: string;
	/** The CLI's default, where it names none. */
	effort?: string;
	/** Added to the agent's system prompt: who it is, and how it works. */
	instructions?: string;
};

/** Which of the repository's agents a workspace was started as, and what it was called then. */
export type PresetRef = Pick<Preset, 'name' | 'label'>;

/**
 * What a repository's `.geordi.yml` says, as it applies to one workspace: that of the
 * workspace if it has one, otherwise that of the branch work starts from.
 */
export type RepoConfig = {
	/** In the order the file has them. */
	tasks: Task[];
	/** Run once in a workspace's new worktree, before its agent starts. */
	setup: Script | null;
	/** Run when the workspace is archived, before its worktree is removed. */
	teardown: Script | null;
	/** The repository's parts, in the order the file names them. */
	sections?: RepoSection[];
	/** The repository's agents, in the order the file names them (FDR-026). */
	presets?: Preset[];
	/** How the repository's team works, told to the lead of a team (FDR-026). */
	workflow?: string | null;
	/** The file specified an unusable workflow. Other settings still apply. */
	workflowIgnored?: boolean;
	/** The workspace's spare ports: the first, and how many. */
	ports: { first: number; count: number } | null;
	/** What is wrong with the file, if it can't be made sense of. */
	problem: string | null;
	/** Which file this is from: the workspace's own, or the one on the branch work starts from. */
	source: 'workspace' | 'base' | null;
	/** What that file is called; `null` if there is none. */
	file: string | null;
};

/** The environment variable that holds a task's port: `GEORDI_PORT_WEB`, `GEORDI_PORT_WEB_LIVE`. */
export const portVariable = (...names: string[]) =>
	['GEORDI_PORT', ...names].join('_').toUpperCase().replaceAll('-', '_');

/**
 * What a `.geordi.yml` can say, for agents to read (`configuration_reference`). The daemon's
 * parser (`config.ts`) accepts exactly these; a test holds the two together.
 */
export const CONFIG_SETTINGS = {
	tasks: {
		does: "Named things to run or open, in the order the Tasks panel shows them (names: lower case letters, digits and dashes). Each has a `command`, a `url`, or both, and may have a `label` (a display name of 1–100 characters; the key still identifies it). You can group tasks by their labels: labels that begin alike with ` / ` (`Sorties / Ring 1`, `Sorties / Ring 2`) make a task group, which the person can fold, each task named by the rest (`Ring 1`); the group stands where its first task is. Group tasks where a repository has many, to keep the panel short (the services of one app, variants of one command); a short list needs no groups. `ports` names the ports the command listens on (`ports: [http, live]`). Port names are the workspace's, and each is one task's: two tasks can't list the same name. They are separate from task names; naming a server's main port after its task (`web` listening on `web`) is usual. Each is the workspace's for as long as it lives, and reaches everything in the workspace as `GEORDI_PORT_HTTP`, `GEORDI_PORT_LIVE` (upper case, dashes as underscores); the task's own command also gets its first as `$PORT`. A task without `ports` gets none. It counts as up once something listens on all of its ports, or at once without any. `url` is where to look at it; for more places to look, give each a task of its own with its `url`. In a URL, `{http}` is the port named `http`, and the task that lists it has to be up first too. A URL can lead anywhere on the web (`http` or `https`): a port on this machine is waited for until it answers; any other address is opened as it is. `needs` lists the tasks that have to be up before this one starts; stopping one stops those that need it. Running a task starts what it needs, then its command, and opens its `url` once that answers. A task with only a `url` that needs nothing just opens it. `default: true` marks the tasks the Run shortcut (⌥⌘R) runs or opens. Commands run in the person's shell in the workspace's directory, and should keep running until stopped.",
		example:
			'tasks:\n  db:\n    command: docker compose up db\n    ports: [postgres]\n  web:\n    label: Development server\n    command: pnpm dev --port $PORT\n    ports: [http, hmr]\n    needs: [db]\n    url: http://localhost:{http}/\n    default: true\n  admin:\n    label: Admin area\n    url: http://localhost:{http}/admin\n  seed:\n    label: Data / Seed the database\n    command: pnpm db:seed\n  reset:\n    label: Data / Reset the database\n    command: pnpm db:reset\n  docs:\n    url: http://localhost:8080/\n  mail:\n    label: Mailpit\n    url: https://mailpit.k8s.orb.local/'
	},
	setup: {
		does: "A command that gets a new workspace ready to work in: installing dependencies, copying an `.env`, setting up a database. It runs once, in the workspace's directory, when its worktree is made from the main line (not in one started from another branch, which an agent may have written: there the agent sets up itself), in a terminal the person can watch; the agent's first turn waits for it. If it fails, the agent is told, with the end of its output. It gets the workspace's ports (`GEORDI_PORT…`) like everything else. A person has to agree to it once per repository (and again whenever it changes); until then it does not run, and the agent is told so.",
		example: 'setup: pnpm install && cp ../.env .env'
	},
	teardown: {
		does: 'A command that cleans up after a workspace when a person archives it, before its directory is removed: stopping services, dropping databases. It gets the same ports as everything in the workspace did. It has two minutes; archiving goes on however it ends. A person agrees to it together with the first commands they agree to run in the repository.',
		example: 'teardown: docker compose down --volumes'
	},
	sections: {
		does: "The repository's parts, each a `path` (a directory, from the top of the repository) with a human-readable `title` (1–100 characters). Worth adding where a repository has distinct parts that changes often cross, such as the apps and packages of a monorepo. The Changes tab groups a workspace's changed files under these titles, in this order, when they touch more than one section. A file belongs to the section with the longest path that contains it, so one section may lie within another; files in none are listed last, under Other. Each path may be named only once. A section is shown with the picture nearest its directory, as a repository is with its favicon or logo; a `.geordi.svg` or `.geordi.png` right in its directory is one made for Geordi, and comes first (one at the top of the repository is the repository's). `icon` names another (a PNG, JPEG, WebP, GIF or SVG in the repository). Keep to a handful, in the order people read the project (the most important first), each a whole app, package or area rather than every folder, with the title people call it by (`Web app`, not `apps/web`).",
		example:
			'sections:\n  - path: apps/web\n    title: Web app\n    icon: apps/web/static/logo.svg\n  - path: apps/api\n    title: API\n  - path: docs\n    title: Documentation'
	},
	agents: {
		does: "Agents set up for this repository's recurring roles (a reviewer, a docs writer), keyed by name (lower case letters, digits and dashes). People pick one in the composer to lead the team, or a plain model to work without it; coordinating agents start one with `start_agent`'s `preset` (see `list_presets`), and work delegated from another repository goes to the first by default. Each has a `label` (its display name), a `description` (one line, at most 200 characters: what it is for and when to use it; this is what coordinating agents choose by, so write it for them), a `provider` (`claude`, `codex` or `opencode`), and optionally a `model` (as its CLI knows it; the CLI's default if left out), an `effort` (the CLI's default if left out) and `instructions`, which are added to the agent's system prompt: say who it is and how it works, not what to do this time (the person or the coordinator says that). A running conversation keeps the instructions it started with. Take `model` and `effort` from `list_models`, by their ids; `check_configuration` says when one is not on offer. These are Geordi's agents, each started as a workspace of its own: not a coding CLI's subagents (such as `.claude/agents`), which Geordi does not read. When you set up several agents to work as a team, always include a coordinator (`coordinator`) that plans, delegates to the others and reports to the person, and name it first: the first agent leads, in Team Chat and when another repository's agent delegates work here. Keep the team small: a coordinator and one or two others are enough for most repositories. Prefer one agent with a broad role over several narrow ones, and add another only for recurring work that needs different instructions, a different model or a fresh pair of eyes (a reviewer). If the person asks for particular roles or a larger team, set up what they ask for. Say how the team works together under `workflow`, not in the coordinator's instructions.",
		example:
			'agents:\n  coordinator:\n    label: Coordinator\n    description: Leads Team Chat; plans the work, delegates it to the other agents and reports back.\n    provider: claude\n    model: opus\n    effort: high\n    instructions: |\n      You lead this team. Keep the person informed in a few lines, and decide with them what\n      is theirs to decide. Write code yourself only for small fixes.\n  reviewer:\n    label: Reviewer\n    description: Reviews a branch for bugs and broken conventions; changes no code.\n    provider: claude\n    model: opus\n    effort: high\n    instructions: |\n      You review the changes on this branch against its base. Read the diff, then the code\n      around it. Report each bug with the file and line, most severe first. Change nothing.'
	},
	workflow: {
		does: "How the repository's team works, in words, for the agent that leads it, in Team Chat or on work delegated from another repository: it is added to the lead's system prompt when its session begins (a running conversation keeps the workflow it started with). A person can also pick a plain model instead of the team: where the repository has `agents`, that model is not told the workflow. Describe the process, not a role: the steps work goes through, which agent takes each (by its name under `agents`), how work is handed over and reviewed, when a pull request is opened, and when to ask the person. Keep each agent's `instructions` to how that role does its own work and the process here, so that either can change without the other. When a person asks you to set up a team, write both: `agents`, with the coordinator first, and a `workflow` that uses them. Ask the person how they like to work rather than guessing, and keep it short: it goes into every session that leads the team.",
		example:
			'workflow: |\n  1. The coordinator agrees on a plan with the person before any code is written.\n  2. The work is done on a branch of its own, with a draft pull request.\n  3. The reviewer reviews every branch before it is ready; what it finds is fixed and\n     reviewed again.\n  4. The coordinator tells the person when the pull request is ready to merge.\n  Ask the person before changing a public API or adding a dependency.'
	}
} as const;

/**
 * The jobs to start so that `names` are up, each after the ones it needs. Names that are
 * not jobs are left out: the file may have changed since they were asked for.
 */
export function startOrder(jobs: Pick<Task, 'name' | 'needs'>[], names: string[]): string[] {
	const byName = new Map(jobs.map((job) => [job.name, job]));
	const order: string[] = [];
	const visit = (name: string, seen: string[]) => {
		const job = byName.get(name);
		// a job that needs itself, however indirectly, is refused when the file is read
		if (!job || order.includes(name) || seen.includes(name)) return;
		for (const needed of job.needs) visit(needed, [...seen, name]);
		order.push(name);
	};
	for (const name of names) visit(name, []);
	return order;
}

/** The jobs that can't go on without `name`: those that need it, and those that need them. */
export function dependentsOf(jobs: Pick<Task, 'name' | 'needs'>[], name: string): string[] {
	const found: string[] = [];
	const visit = (needed: string) => {
		for (const job of jobs)
			if (job.needs.includes(needed) && !found.includes(job.name)) {
				found.push(job.name);
				visit(job.name);
			}
	};
	visit(name);
	return found;
}

/** How long a teardown script may take, before its worktree is removed regardless. */
export const TEARDOWN_TIMEOUT_MS = 120_000;
/** How long removing a worktree may take, with its teardown script. */
export const REMOVE_TIMEOUT_MS = TEARDOWN_TIMEOUT_MS + 30_000;

/** A job's terminal is named after it, so that it can be told from a shell someone opened. */
export const JOB_TERMINAL = 'run-';
/** Names of tasks and ports: they end up in terminal names, and in the names of environment variables. */
export const CONFIG_NAME = /^[a-z][a-z0-9-]{0,30}$/;

/** A note on a change, as a release tool keeps them until the next release: what changed, and how much it matters. */
export type ReleaseNote = {
	/** The note's file, from the top of the repository. */
	path: string;
	/** What kind of change it is, in the tool's (or the repository's) own words: `fix`, `feature`, … */
	type: string;
	breaking: boolean;
	/** What it says, as Markdown. */
	body: string;
	/** What this workspace does to it; `null` if it was pending without this work, just as it is. */
	change: ReleaseNoteChange | null;
};

/**
 * What a workspace does to a release note, compared with where its work started: adds it, or
 * edits it, with what it said before. Where that can't be read, `edited` holds what the note
 * says now: it is known to be edited, with no difference to show.
 */
export type ReleaseNoteChange =
	{ kind: 'added' } | ({ kind: 'edited' } & Pick<ReleaseNote, 'type' | 'breaking' | 'body'>);

/** A package whose release level rises when the PR merges. */
export type ReleaseIncrease = {
	path: string;
	name: string;
	before: string;
	from: string;
	after: string;
	to: string;
};

/** Returned instead of merging when the person needs to make a choice. */
export type ReleaseReview = {
	token: string;
	increases: ReleaseIncrease[];
	problem: string | null;
};

/** One of a repository's packages, as its release tool sees it: where it stands, and where its pending notes take it. */
export type ReleasePackage = {
	/** Its directory, from the top of the repository. */
	path: string;
	name: string | null;
	version: string;
	/** How far the pending notes move the version: `major`, `minor`, `patch`, `none`; the tool's own word otherwise. */
	bump: string;
	/** The version the next release would have; `null` if the tool can't say. */
	nextVersion: string | null;
	notes: ReleaseNote[];
	/** What the tool finds wrong with the package or its notes. */
	problems: string[];
};

/**
 * What a workspace's worktree holds for the repository's next releases (FDR-007), as its
 * release tool reads it: once the workspace is merged, that is what the main branch holds.
 */
export type ReleasePlan = {
	/** Which tool the repository uses, and what it is called. */
	tool: string;
	name: string;
	packages: ReleasePackage[];
	/** Why the tool couldn't be asked, if it couldn't. */
	problem: string | null;
	/**
	 * The command that asks the tool, if nobody has agreed to running it in this repository
	 * yet: it runs as the person, in a directory that is the agent's to write, so it is the
	 * person's to allow (once; see `approveRun`). Until then there is nothing else to show.
	 */
	ask: string | null;
};

/**
 * Whether the daemon can read a repository on its upstream forge, as Settings shows it: a
 * summary, and what was found. `none` is an origin on no forge (a local path); `setup` means the forge
 * setup guide helps. Never carries credentials or the forge's own error text.
 */
export type ForgeDiagnostic = {
	status: 'ok' | 'problem' | 'none';
	summary: string;
	setup?: boolean;
	/** The origin's URL, without any credentials it carries. */
	origin?: string;
	/** The kind of forge that matched (`github`, `forgejo`, …). */
	forge?: string;
	access?: 'anonymous' | 'credentials';
};

/** Questions the forge asks a daemon about a workspace; answered once, never stored. */
/** A small picture, as it is served: its media type, and its bytes in base64. */
export type RepoIcon = { type: string; data: string };

export type PortConflict = {
	port: number;
	listener: { pid: number; name: string } | null;
	/** Confirms the listener seen on this job's port. */
	confirmation?: string;
	problem?: string;
};

export type DaemonRequest =
	| { kind: 'closeAgentSession'; workspaceId: string }
	| { kind: 'validateAgentExecutables'; executables: AgentExecutables }
	/** Opens Codex's browser login on the daemon's machine; `codex.login` says how it goes. */
	| { kind: 'startCodexLogin' }
	| { kind: 'cancelCodexLogin'; id: string }
	/** What changed since the workspace branched off, and whether it is committed and pushed. */
	| ({
			scan?: string;
			includePending?: boolean;
			worktreeHints?: WorktreeHint[];
	  } & WorktreeRef &
			({ kind: 'changes' } | { kind: 'sidebarChanges' }))
	/** A version of the work that archiving would discard, or null for a clean worktree. */
	| ({ kind: 'archiveState' } & WorktreeRef)
	/**
	 * Removes the worktree (the branch stays). Refuses if it has uncommitted or untracked
	 * files, unless the reviewed version still matches. With `teardown`, runs the repository's
	 * teardown script first, if a person agreed to it: give this `REMOVE_TIMEOUT_MS`. Only
	 * for a person archiving: unasked, it would run what an agent wrote in the worktree.
	 */
	| ({
			kind: 'removeWorktree';
			reviewed?: string;
			/** Final notes already saved by the forge. Refuse a later edit. */
			savedScratchpad?: string | null;
			teardown: boolean;
			/** Delete remaining workspace files even when the registered checkout is gone. */
			removingRepository?: boolean;
	  } & WorktreeRef)
	/** A person has seen these commands of the repository's jobs and agreed to run them; the daemon notes that. */
	| ({ kind: 'approveRun'; commands: string[] } & WorktreeRef)
	/**
	 * Waits until something on this machine listens on `port`, for `timeoutMs` at most.
	 * Answers whether something does.
	 */
	| { kind: 'portReady'; port: number; timeoutMs: number; family?: 4 | 6 }
	/**
	 * Checks the job's assigned port before launch. A matching confirmation requests that
	 * the daemon stop the observed listener. Returns null once the port is free.
	 */
	| ({ kind: 'jobPort'; job: string; confirmation?: string } & WorktreeRef)
	/**
	 * Has the workspace carry on with new work (FDR-001): fetches, and moves its worktree to
	 * a new branch off where work in the repository starts. Carries compatible edits. Only the
	 * owner agent may continue during its turn, after its pull request merged or closed.
	 */
	| ({
			kind: 'continueWorktree';
			byAgent?: boolean;
			/**
			 * The local branch whose pull request the forge just saw merged or closed. The
			 * worktree must still be on it, and what is upstream must have been fetched.
			 */
			settled?: { branch: string; pull: KnownPull };
	  } & WorktreeRef)
	/**
	 * Makes sure the workspace's worktree is there, without a turn to make it for: a
	 * workspace started without anything to do yet, or one whose worktree was removed
	 * behind Geordi's back (which comes back from its branch). Answers where it is.
	 */
	| ({ kind: 'prepareWorktree'; requireBranch?: boolean; restoreScratchpad?: string } & WorktreeRef)
	/** What the worktree holds for the repository's next releases; `null` if it uses no release tool we know. */
	| ({ kind: 'release' } & WorktreeRef)
	| ({ kind: 'editReleaseNote'; path: string; original: string; body: string } & WorktreeRef)
	/** Snapshot before deletion. A missing worktree can mean a retry after a lost reply. */
	| ({ kind: 'archiveScratchpad' } & WorktreeRef)
	/** What is in the workspace's scratchpad, `.context/scratchpad.md` (FDR-021). */
	| ({ kind: 'scratchpad' } & WorktreeRef)
	/** The files in the worktree's scratch folder, `.context`, but for the scratchpad: as many as are worth listing. */
	| ({ kind: 'artifacts' } & WorktreeRef)
	/** Writes the scratchpad only if the editor’s original text still matches the file. */
	| ({ kind: 'writeScratchpad'; text: string; expected: string | null } & WorktreeRef)
	/** What the repository's configuration says for this workspace. */
	| ({ kind: 'config' } & WorktreeRef)
	/**
	 * The agents a new workspace may be started as (FDR-026): those of the file on the branch
	 * its work would start from, `base` or where work in the repository starts. `fresh`: as the
	 * upstream has it now, for a workspace that is about to start from there.
	 */
	| { kind: 'presets'; repoPath: string; base?: string; fresh?: boolean }
	/** Current contents of a worktree-relative file, including files with no changes. */
	| ({ kind: 'source'; path: string } & WorktreeRef)
	/** A bounded slice of a worktree file, for downloading it without decoding it as text. */
	| ({ kind: 'download'; path: string; offset: number } & WorktreeRef)
	/** Both versions of one of those files. */
	| { kind: 'turnFile'; repoPath: string; blobs: TurnBlobs }
	| { kind: 'releaseTurnRefs'; repoPath: string; workspaceIds: string[] }
	| ({ kind: 'diff'; path: string; uncommitted?: boolean } & WorktreeRef)
	/** Which of these worktree-relative paths are files in the worktree, and which directories. */
	| ({ kind: 'paths'; paths: string[] } & WorktreeRef)
	/** Opens a directory in the worktree in the file manager of the daemon's machine (Finder). */
	| ({ kind: 'openFolder'; path: string } & WorktreeRef)
	/** Opens an HTML file in the worktree in the browser of the daemon's machine, at a fragment (`#…`) if given. */
	| ({ kind: 'openPage'; path: string; fragment?: string } & WorktreeRef)
	/** Opens a worktree file in the default app of the daemon's machine, if `opensInDefaultApp`. */
	| ({ kind: 'openFile'; path: string } & WorktreeRef)
	/**
	 * Shows a worktree file or directory, or a picture or sound the workspace's agent referred to (`path` as for `picture`) in
	 * its folder, in the file manager of the daemon's machine (Finder).
	 */
	| ({ kind: 'reveal'; path: string } & WorktreeRef)
	/**
	 * A picture on the daemon's machine that the workspace's agent referred to, to be shown
	 * where it did. `path` is as the agent wrote it: from the worktree, or absolute. `null`
	 * if there is no such file, or it is neither a picture nor a sound (shown as a player). Set worktreeOnly for pictures in repository documents.
	 */
	| ({ kind: 'picture'; path: string; worktreeOnly?: boolean } & WorktreeRef)
	/** Where the worktree's branch belongs upstream. */
	| ({ kind: 'upstreamBranch'; scan?: string } & WorktreeRef)
	/**
	 * Looks at what merging a worktree's pull request, as `candidate` has it, would release.
	 * Refused unless the worktree is at that very commit. `null` if there is nothing for a
	 * person to confirm (any more, with the `confirmation` they gave). `auto`: for auto-merge.
	 */
	| ({
			kind: 'reviewMerge';
			candidate: MergeCandidate;
			auto: boolean;
			confirmation?: string;
	  } & WorktreeRef)
	/**
	 * Brings the latest of the branch the workspace's work is based on into its branch, where
	 * git can do that by itself: nothing uncommitted, no agent at work, no conflicts.
	 */
	| ({ kind: 'updateWorktree' } & WorktreeRef)
	| ({ kind: 'composerPaths'; paths: string[] } & (WorktreeRef | { repoPath: string }))
	/** Up to forty ranked paths with highlight positions for the composer. */
	| ({ kind: 'findFiles'; query: string } & (WorktreeRef | { repoPath: string }))
	/** Where a repository's `origin` remote points, for the forge to ask upstream (ADR-018). */
	| { kind: 'origin'; repoPath: string; scan?: string }
	/** Fetches from `origin`, after a merge there: every worktree of the repository then sees it. */
	| { kind: 'fetchUpstream'; repoPath: string }
	/** The picture a repository has of itself (a favicon, a logo); `null` if it has none. */
	| { kind: 'repoIcon'; repoPath: string }
	/** The branches a new worktree may start from, the most recently committed to first. */
	| { kind: 'branches'; repoPath: string }
	| { kind: 'terminalActivity'; workspaceId: string }
	/** A viewer needs all available output. An agent only needs the last few lines. */
	| { kind: 'scrollback'; terminalId: string; tailChars?: number };

/**
 * A repository's `origin` remote: its URL, or `null` where it has none. `problem`: why
 * the daemon could not say (the checkout is missing, Git failed).
 */
export type RepoOrigin = { url: string | null; problem?: string };

/** Highlight positions are UTF-16 offsets into the repository-relative path. */
export type FileMatch = { path: string; indices: number[] };

export type DaemonResults = {
	closeAgentSession: boolean;
	validateAgentExecutables: { problem: string | null };
	startCodexLogin: null;
	cancelCodexLogin: null;
	changes: Changes;
	sidebarChanges: SidebarChanges;
	archiveState: string | null;
	archiveScratchpad: { text: string | null } | null;
	/** The branch the worktree was on, as with `changes`; `null` if it was not there or on none. */
	removeWorktree: { branch: string | null };
	prepareWorktree: { path: string; branch: string };
	continueWorktree: { branch: string; baseRef: string; baseSha: string };
	approveRun: null;
	portReady: boolean;
	jobPort: PortConflict | null;
	config: RepoConfig;
	release: ReleasePlan | null;
	composerPaths: ('file' | 'folder' | null)[];
	findFiles: FileMatch[];
	editReleaseNote: null;
	/** The text of the scratchpad, or `null` if there is no readable file. */
	scratchpad: { text: string | null };
	artifacts: Artifacts;
	writeScratchpad: null | { conflict: string | null };
	origin: RepoOrigin;
	repoIcon: RepoIcon | null;
	/** `start`: the branch work starts from unless another is named. */
	branches: { start: string | null; branches: string[] };
	presets: { presets: Preset[]; problem: string | null };
	turnFile: TurnText | null;
	releaseTurnRefs: null;
	diff: FileVersions;
	source: FileContent | null;
	download: { data: string; size: number; version: string } | null;
	paths: { files: string[]; folders: string[] };
	openFolder: null;
	openPage: null;
	openFile: null;
	reveal: null;
	picture: Picture | Sound | null;
	/** `null` if the repository has no `origin`, or the worktree is on no branch. */
	upstreamBranch: UpstreamBranch | null;
	reviewMerge: ReleaseReview | null;
	fetchUpstream: null;
	/** `false` if it was left alone: bringing it up to date takes an agent's judgement. */
	updateWorktree: boolean;
	terminalActivity: boolean;
	/**
	 * `end` is the terminal's output position after `data`: output with a lower `offset` is
	 * already part of it. `null` if the terminal isn't running.
	 */
	scrollback: { data: string; end: number } | null;
};

export type TerminalSize = { cols: number; rows: number };

/** One thing an agent wants to know of the person: answered with one of `options`, or in their own words. */
export type Question = {
	question: string;
	/** A word or two saying what it is about. */
	header?: string;
	optional?: boolean;
	options: { label: string; description?: string }[];
	/** Whether several of the options may be chosen. */
	multiSelect: boolean;
};

export type PlanEntry = { content: string; status: string };
export type AgentPlan =
	{ type: 'items'; entries: PlanEntry[] } | { type: 'markdown'; content: string };

/**
 * What happens in a workspace's conversation with its agent, normalised across agent CLIs.
 * The daemon emits these; the forge stores them verbatim in its event log.
 */
export type SubagentState = 'running' | 'waiting' | 'done' | 'stopped' | 'failed' | 'unknown';

export type SubagentUpdate =
	| { kind: 'info'; title?: string | null; description?: string | null; state?: SubagentState }
	| { kind: 'message'; id: string; text: string; incoming: boolean }
	| ({
			kind: 'tool';
			id: string;
			name?: string;
			input?: string;
			output?: string;
			isError?: boolean;
			diff?: ToolDiff;
	  } & ToolInfo);

/** What ACP kinds of tool call there are: how a client may show one. */
export const TOOL_KINDS = [
	'read',
	'edit',
	'delete',
	'move',
	'search',
	'execute',
	'think',
	'fetch',
	'switch_mode',
	'other'
] as const;
export type ToolKind = (typeof TOOL_KINDS)[number];

/** A file a tool call works on, as the agent names it (absolute, mostly). */
export type ToolLocation = { path: string; line?: number };

/**
 * What an agent says about a tool call, for people: its kind, a readable title, the files
 * it touches. Absent in events from before Geordi knew them, and where an agent says none.
 */
export type ToolInfo = { toolKind?: ToolKind; title?: string; locations?: ToolLocation[] };

/**
 * What a tool call changed in files, as the agent reports it (ACP `diff` content), kept
 * with its result once it succeeded. Untrusted text: whoever shows it must parse it safely.
 */
export type ToolDiff = {
	/** Each file changed, by absolute path; `operation` is ACP's (`add`, `delete`, `modify`, `move`, `copy`, or newer). */
	files: { operation: string; path: string; oldPath?: string; fileType?: string }[];
	/** The changes as a git patch, with absolute paths; absent if the agent sent none, or `tooLarge`. */
	patch?: string;
	/** Each text hunk includes the entire file on both sides of the change. */
	fullContext?: boolean;
	/** The patch was left out: it was larger than the event log keeps. */
	tooLarge?: boolean;
};

/**
 * How full the agent's context is, as its root session last said (ACP `usage_update`):
 * `used` of `size` tokens, and what the session has cost so far, where the agent says.
 */
export type ContextUsage = {
	used: number;
	size: number;
	cost?: { amount: number; currency: string };
};

/**
 * One of the usage limits of the subscription an agent runs on (a five-hour window, a
 * week), as its provider last said. Live data: account-wide, never stored.
 */
export type UsageLimit = {
	/** Which window it is, for people: `5h`, `Week`, `Week (Opus)`. */
	name: string;
	/** How long the window is, in minutes, where the provider says. */
	minutes?: number;
	/** How much of it is used, 0 to 100, where the provider says. */
	usedPercent?: number;
	/** When it starts over (milliseconds since the epoch), where the provider says. */
	resetsAt?: number;
	/** `limited` once used up, `warning` when close to it. */
	status: 'ok' | 'warning' | 'limited';
};

export type BackgroundTask = {
	/** Identifies this live task for as long as its host can stop it. */
	stopId?: string;
	stopping?: boolean;
	stopError?: string;
	type: 'terminal' | 'tool_call' | 'subagent';
	id: string;
	/** Absent for work owned by the root ACP session. */
	session?: string;
	label?: string;
	toolCallId?: string;
};

/**
 * One of the agent's own commands (a slash command or a skill), as its CLI offers them: the
 * person invokes one by beginning a message with `/name`. The agent's live data (ADR-003),
 * never stored.
 */
export type AgentCommand = {
	/** Without the leading `/`. */
	name: string;
	description?: string;
	/** What it takes after its name, if anything. */
	hint?: string;
};

/**
 * What an agent says of its session that is live data, not history (ADR-003): never an
 * event, said again by a reconnecting daemon. Each is there only once the agent has said it.
 */
export type AgentLive = {
	sessionModel?: SessionModel;
	/** What it has running in the background. */
	background?: BackgroundTask[];
	/** How full its context is, said after every model step. */
	usage?: ContextUsage;
	/** Its own commands, all of them, whenever they change. */
	commands?: AgentCommand[];
	/** The usage limits of the subscription it runs on, all of them, as it last said. */
	limits?: UsageLimit[];
	/**
	 * When it said them (milliseconds since the epoch): they are the account's, so the
	 * latest any session said stands, and an idle session's older ones must not replace it.
	 */
	limitsAt?: number;
	/** What it suggests the person say next, now that its turn is over; `null` once withdrawn. */
	suggestion?: string | null;
};

export type AgentEvent =
	| { kind: 'subagent'; path: string[]; update: SubagentUpdate }
	| { kind: 'message.received'; id: string }
	/** The workspace's worktree is ready. */
	| { kind: 'worktree'; path: string; branch: string }
	/** The agent CLI's own session ID, needed to resume the conversation in the next turn. */
	| { kind: 'resume'; id: string }
	/**
	 * A message of the agent's, as far as it has said it. Said again with the same `id` (in
	 * the same turn), it is the whole message so far. Older events have no `id`.
	 */
	| { kind: 'text'; id?: string; text: string }
	/** A complete snapshot, or null when the wrapper withdraws this plan. */
	| { kind: 'plan'; id: string; plan: AgentPlan | null }
	/**
	 * The agent compacts its context: said when it begins and again when it ends, with how
	 * full the context was before and after, where the agent says. Never what it kept.
	 */
	| ({ kind: 'compaction'; id: string } & Compaction)
	| ({ kind: 'tool'; id: string; name: string; input: string } & ToolInfo)
	/** What an agent said of a tool call after it began: only what changed. */
	| ({ kind: 'tool.update'; id: string; input?: string } & ToolInfo)
	| { kind: 'tool.result'; id: string; output: string; isError: boolean; diff?: ToolDiff }
	/** What the agent calls its session (ACP `session_info_update`), at any time. */
	| { kind: 'title'; title: string }
	/** A form stays open until answered, withdrawn, or its turn ends. Older forms block. */
	| { kind: 'question'; id: string; questions: Question[]; blocking?: boolean }
	/** The host accepted the answer for this outstanding ACP request. */
	| { kind: 'answer.received'; id: string }
	| { kind: 'question.closed'; id: string }
	/**
	 * The agent has begun to work: on what it was told, or of its own accord (something it
	 * ran in the background has finished). Said once per turn, before anything else of it.
	 */
	| { kind: 'turn.started' }
	/** Every turn ends with exactly one of these two, with what it used where the agent says. */
	| { kind: 'turn.completed'; diff?: TurnDiff; usage?: TurnUsage }
	| {
			kind: 'turn.failed';
			diff?: TurnDiff;
			/** What went wrong, for the person to read. `Stopped` if someone asked for it. */
			error: string;
			/** What there is to know beyond that: an exit code, what the CLI wrote to its standard error. */
			detail?: string;
			/** Cut off from outside (a reboot, a killed process), so the person may resume it (ADR-010). */
			interrupted?: true;
			usage?: TurnUsage;
	  };

export type Compaction = {
	status: 'running' | 'completed' | 'failed' | 'cancelled';
	tokensBefore?: number;
	tokensAfter?: number;
};

/** Both versions of a file a turn changed, as the viewer shows them. */
export type TurnText = { old: FileContent | null; new: FileContent | null };
export type TurnBlobs = { old: string | null; new: string | null };
/** The net worktree diff for a turn, with repository-relative paths. */
export type TurnDiff = Omit<ToolDiff, 'files'> & {
	added: number;
	removed: number;
	files: (ToolDiff['files'][number] & { blobs?: TurnBlobs; added?: number; removed?: number })[];
};

/** The tokens one turn used, as ACP's (unstable) `Usage` reports them. */
export type TurnUsage = {
	totalTokens: number;
	inputTokens: number;
	outputTokens: number;
	thoughtTokens?: number;
	cachedReadTokens?: number;
	cachedWriteTokens?: number;
};

/** Forge → daemon. */
export type ForgeMessage =
	| { type: 'workspace.ack'; workspaceId: string; cursor: string }
	/** First message on every connection. */
	| { type: 'challenge'; nonce: string }
	/** Reply to a valid `hello`; the daemon trusts the forge only after verifying it. */
	| { type: 'welcome'; proof: string; executables?: AgentExecutables; keepAwake?: boolean }
	| { type: 'agent.executables'; executables: AgentExecutables }
	/** Whether to keep the computer from sleeping while agents are at work. */
	| { type: 'keepAwake'; on: boolean }
	/**
	 * Says something to the workspace's agent (ADR-010). If its CLI is not running, it is
	 * started with what is given here; if it is, the message reaches it as it runs: between
	 * turns it starts one, during a turn it steers.
	 */
	| ({
			type: 'agent.message';
			workspaceId: string;
			agent: Agent;
			settings: AgentSettings;
			/** Lets the agent call Geordi's agent API (ADR-004) as this workspace. */
			apiToken: string;
			/** The CLI's own ID of the conversation so far; `null` if this is its beginning. */
			resumeId: string | null;
			/**
			 * Claude only: tell Claude Code that Geordi started it (`CLAUDE_CODE_ENTRYPOINT`),
			 * instead of the Agent SDK's `sdk-ts`. Experimental; a choice in Settings.
			 */
			identify?: boolean;
			/**
			 * What the agent is told on top of its CLI's own system prompt: that it works in Geordi,
			 * and how. `SCRATCHPAD_TOKEN` in it stands for the scratchpad's absolute path.
			 */
			instructions?: string;
			/**
			 * The worktree whose scratchpad (FDR-021) this session shares: a team's is its lead's.
			 * The daemon lets the session write its `.context` folder. Absent: its own.
			 */
			scratchpad?: WorktreeRef;
			/** The repository's agent this workspace was started as: its instructions are added (FDR-026). */
			preset?: string;
			/**
			 * Whether to tell it of the repository's agents, for it to delegate to. Started as the
			 * first of them, it leads them, and is told the repository's workflow too (FDR-026).
			 */
			offerPresets?: boolean;
			/**
			 * Whether it leads a Team Chat: it is told the repository's workflow, unless it is a
			 * model picked instead of the repository's agents (FDR-026).
			 */
			lead?: boolean;
			prompt: string;
			deliveryId?: string;
			images?: MessageImage[];
	  } & WorktreeRef)
	/** Stops what the agent is doing. Its CLI goes on running, to be told what to do instead. */
	| { type: 'agent.stopTask'; workspaceId: string; stopId: string }
	| { type: 'agent.stop'; workspaceId: string }
	/** Answers a `question` the agent asked: one answer per question, in their order. */
	| { type: 'agent.answer'; workspaceId: string; questionId: string; answers: string[] }
	| { type: 'request'; id: string; request: DaemonRequest }
	| { type: 'cancelRemoval'; id: string }
	/**
	 * The worktrees someone is looking at right now (`open`), or all others in use
	 * (`background`), all of them: the daemon watches their files and reports changes, and
	 * stops watching any that are listed in neither.
	 */
	| { type: 'watch'; worktrees: WatchRef[]; scope?: WatchScope }
	/** The pull request of the (local) branch a worktree is on, when it is another or changed. */
	| { type: 'worktree.pull'; worktreeId: string; branch: string; pull: KnownPull | null }
	/**
	 * Starts a shell in the workspace's directory. A workspace can have several terminals.
	 * With `run`, it runs one of the repository's jobs instead (or, as job `setup`, its setup
	 * script): `command` is that job's
	 * command as the person who asked for it saw it. The daemon runs it only if the file
	 * still says exactly that (the file is the agent's to change at any moment), and only if
	 * a person has agreed to that command (`approveRun`).
	 */
	| ({
			type: 'terminal.open';
			/** Text from a code block the person chose to run in this shell. */
			initialCommand?: string;
			terminalId: string;
			run?: { job: string; command: string };
	  } & WorktreeRef &
			TerminalSize)
	| { type: 'terminal.input'; terminalId: string; data: string }
	| ({ type: 'terminal.resize'; terminalId: string } & TerminalSize)
	/** Ends the shell. */
	| { type: 'terminal.close'; terminalId: string };

/** Daemon → forge. */
export type DaemonMessage =
	| { type: 'agent.harnesses'; harnesses: Harness[] }
	/** How signing in to Codex goes: said as it changes, and again on reconnecting. */
	| { type: 'codex.login'; login: CodexLogin | null }
	/**
	 * What changed in what the workspace's agent says of its session (`AgentLive`). Live,
	 * unacknowledged: said as it changes, and all of it again on reconnecting.
	 */
	| { type: 'workspace.live'; workspaceId: string; live: AgentLive }
	| {
			type: 'hello';
			protocol: number;
			/** Stable identity of the daemon's exclusively held session directory. */
			daemonId: string;
			/** The daemon's challenge for the forge. */
			nonce: string;
			/** Answer to the forge's challenge. */
			proof: string;
			/**
			 * The workspaces whose agent is at work, as far as the forge has been told (or is
			 * about to be, having been sent a message). An agent that began a turn of its own
			 * accord while the forge was away is not among them: it says so itself, next.
			 */
			running: string[];
			sessions?: string[];
			/** Terminals currently running on this daemon. */
			terminals: string[];
			/** Those of them whose command has ended (see `terminal.ended`), with its status. */
			ended?: Record<string, number>;
			/** Setup terminals showing a notice instead of running the script. */
			skippedSetups?: string[];
			/** The models and effort levels this daemon's agent CLIs offer. */
			harnesses: Harness[];
	  }
	| { type: 'workspace.event'; workspaceId: string; event: AgentEvent; cursor?: string }
	/** Answers a `request`, with either a result (see `DaemonResults`) or an error. */
	| { type: 'response'; id: string; result?: unknown; error?: string }
	/** `offset` counts the characters this terminal's shell had put out before `data`. */
	| { type: 'terminal.output'; terminalId: string; data: string; offset: number }
	| { type: 'terminal.exit'; terminalId: string }
	/**
	 * The command a terminal was opened to run (a job, a script) has ended, with this status.
	 * The terminal is still there, for its output to be read, until someone closes it.
	 */
	| { type: 'terminal.ended'; terminalId: string; status: number }
	/**
	 * The daemon started a terminal of its own accord: a new worktree's setup script. Those
	 * the forge asks for, it knows of.
	 */
	| {
			type: 'terminal.opened';
			terminalId: string;
			skippedSetup?: boolean;
			run?: { job: string; command: string };
	  }
	/** Something changed in a watched worktree's files or Git state. */
	| { type: 'worktree.changed'; worktreeId: string };
