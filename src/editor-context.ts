import type { EditorState, Line } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { editorInfoField, editorLivePreviewField } from "obsidian";

export const protectedLine = [
  ".HyperMD-codeblock",
  ".HyperMD-table-row",
  ".HyperMD-frontmatter",
  ".HyperMD-math",
  ".HyperMD-html-block",
  ".HyperMD-comment",
].join(", ");

export function isLivePreview(state: EditorState): boolean {
  return state.field(editorLivePreviewField, false) === true;
}

export function editorFile(state: EditorState) {
  return state.field(editorInfoField, false)?.file ?? null;
}

export function editorLineElement(view: EditorView, line: Line): HTMLElement | null {
  if (line.from < view.viewport.from || line.from > view.viewport.to) return null;
  const { node } = view.domAtPos(line.from);
  const element = node.nodeType === 1 ? node as HTMLElement : node.parentElement;
  const row = element?.closest<HTMLElement>(".cm-line");
  return row && row.parentElement === view.contentDOM && view.posAtDOM(row) === line.from ? row : null;
}
