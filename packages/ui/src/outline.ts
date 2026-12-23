import { getContext, setContext } from 'svelte';
import type { rowFolds } from './persisted.svelte.ts';

export type Folds = ReturnType<typeof rowFolds>;
type Outline = {
	folds: Folds;
	nodeId(key: string): string;
	active(key: string): boolean;
	jump(key: string, reveal: string[]): Promise<void>;
};
const context = Symbol('outline');
export const provideOutline = (outline: Outline) => setContext(context, outline);
export const inOutline = () => !!getContext(context);
export const useOutline = () => getContext<Outline>(context);
