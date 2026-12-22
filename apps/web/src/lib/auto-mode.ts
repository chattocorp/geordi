export const AUTO_GRACE_MS = 10_000;

type CheckTarget = { worktreeId: string; number: string };
type Phase =
	| { phase: 'ready'; due?: number }
	| { phase: 'checks'; wait: CheckTarget; due?: number }
	| { phase: 'follow-up'; reviewed?: never; due?: number }
	| { phase: 'deciding'; due?: never };

export type AutoMode = { count: number; reason?: string } & (
	| { status: 'paused' | 'completed'; phase?: never; due?: never }
	| ({ status: 'active'; reviewed?: true } & Phase)
);
