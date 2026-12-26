import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { referenceIcon } from './reference-icons.ts';
import { isReference, referenceLook, type PullTitle } from '@geordi/ui/references';

// Leave Markdown links intact so each editor can use its own serializer.
export const referenceLinks = Extension.create({
	name: 'referenceLinks',
	addProseMirrorPlugins() {
		const titles = new PluginKey<PullTitle | undefined>();
		return [
			new Plugin<PullTitle | undefined>({
				key: titles,
				state: { init: () => undefined, apply: (tr, prev) => tr.getMeta('pullTitles') ?? prev },
				props: {
					decorations(state) {
						const { doc } = state;
						const marks: Decoration[] = [];
						doc.descendants((node, pos) => {
							const link = node.marks.find((mark) => mark.type.name === 'link');
							if (!node.text || !link || !isReference(node.text, link.attrs.href)) return;
							const text = node.text;
							const look = referenceLook(
								text,
								link.attrs.href,
								link.attrs.title,
								titles.getState(state)
							);
							let icon: ReturnType<typeof referenceIcon>;
							marks.push(
								Decoration.widget(
									pos,
									() => {
										icon = referenceIcon(text, look.icon);
										icon.node.title = look.title;
										return icon.node;
									},
									{
										key: JSON.stringify([text, link.attrs.href, look.title]),
										marks: node.marks,
										side: -1,
										destroy: () => icon?.destroy()
									}
								),
								Decoration.inline(pos, pos + node.nodeSize, {
									class: 'reference-pill ' + look.tone,
									title: look.title
								})
							);
						});
						return DecorationSet.create(doc, marks);
					}
				}
			})
		];
	}
});
