import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { isReference } from '@geordi/ui/references';

// Leave Markdown links intact so each editor can use its own serializer.
export const referenceLinks = Extension.create({
	name: 'referenceLinks',
	addProseMirrorPlugins() {
		return [
			new Plugin({
				props: {
					decorations({ doc }) {
						const marks: Decoration[] = [];
						doc.descendants((node, pos) => {
							const link = node.marks.find((mark) => mark.type.name === 'link');
							if (node.text && link && isReference(node.text, link.attrs.href))
								marks.push(
									Decoration.inline(pos, pos + node.nodeSize, { class: 'reference-pill' })
								);
						});
						return DecorationSet.create(doc, marks);
					}
				}
			})
		];
	}
});
