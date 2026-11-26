import { Prec, type Range } from "@codemirror/state";
import { Decoration, EditorView, keymap, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { editorLineElement, isLivePreview, protectedLine } from "../editor-context";

const firstLine = Decoration.line({ class: "feishu-first-line" });
const blankLine = Decoration.line({ class: "feishu-blank-line" });
const softLine = Decoration.line({ class: "feishu-soft-break-line" });
const imageLine = Decoration.line({ class: "feishu-image-line" });
const breakMarker = Decoration.mark({ class: "feishu-break-marker" });
const leadingQuote = /^( {0,3}(?:>[ \t]?)+)[ \t]*/;
const leadingList = /^(\s*)(?:[-+*]|\d{1,9}[.)])([ \t]+)(?:\[[ xX]\][ \t]+)?/;
const standaloneImage = /^\s*(?:!\[\[[^\]]+\]\]|!\[(?:\\.|[^\]\\])*\]\((?:\\.|[^()\\]|\([^()]*\))*\))\s*$/;

function hasBreakMarker(text: string): boolean {
  const slashes = text.match(/\\+$/)?.[0].length ?? 0;
  return slashes % 2 === 1;
}

function hasHardBreak(text: string): boolean {
  return hasBreakMarker(text) || / {2,}$/.test(text);
}

function mayBreak(view: EditorView, pos: number): boolean {
  const line = editorLineElement(view, view.state.doc.lineAt(pos));
  return Boolean(line && !line.matches(`${protectedLine}, .HyperMD-header, .HyperMD-hr`));
}

function continuation(text: string): string {
  const quote = text.match(leadingQuote);
  const inner = text.slice(quote?.[0].length ?? 0);
  const list = inner.match(leadingList);
  if (list) {
    const listIndent = list[0].replace(/\[[ xX]\][ \t]+$/, "");
    return (quote?.[1] ?? "") + listIndent.replace(/[^\t]/g, " ");
  }
  return quote?.[1] ?? inner.match(/^[ \t]*/)?.[0] ?? "";
}

function insertSoftBreak(view: EditorView): boolean {
  const { state } = view;
  const { from, to } = state.selection.main;
  if (!isLivePreview(state) || view.composing || state.readOnly || state.selection.ranges.length !== 1) return false;
  const line = state.doc.lineAt(from);
  if (to > line.to || !mayBreak(view, from)) return false;

  const before = state.sliceDoc(line.from, from);
  if (!before.trim()) return false;
  const insert = (hasBreakMarker(before) ? "" : "\\") + state.lineBreak + continuation(line.text);
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + state.toText(insert).length },
    scrollIntoView: true,
    userEvent: "input",
  });
  return true;
}

function joinSoftBreak(view: EditorView): boolean {
  const { state } = view;
  const { head, empty } = state.selection.main;
  if (!isLivePreview(state) || view.composing || state.readOnly || state.selection.ranges.length !== 1 || !empty) return false;
  const line = state.doc.lineAt(head);
  if (line.number === 1 || !mayBreak(view, head)) return false;
  const previous = state.doc.line(line.number - 1);
  if (!hasBreakMarker(previous.text) || !mayBreak(view, previous.from)) return false;

  const prefix = state.sliceDoc(line.from, head);
  if (prefix && prefix !== continuation(previous.text)) return false;
  const from = previous.to - 1;
  view.dispatch({ changes: { from, to: head }, selection: { anchor: from }, scrollIntoView: true, userEvent: "delete.backward" });
  return true;
}

const spacing = ViewPlugin.fromClass(class {
  decorations: ReturnType<typeof Decoration.set>;

  constructor(view: EditorView) {
    this.decorations = this.build(view);
  }

  update(update: ViewUpdate): void {
    if (update.docChanged || update.viewportChanged || update.selectionSet ||
        isLivePreview(update.startState) !== isLivePreview(update.state)) {
      this.decorations = this.build(update.view);
    }
  }

  private build(view: EditorView) {
    if (!isLivePreview(view.state)) return Decoration.none;
    const { doc, selection } = view.state;
    const ranges: Range<Decoration>[] = [];
    let lastLine = 0;

    for (const range of view.visibleRanges) {
      let line = doc.lineAt(range.from);
      while (line.from <= range.to) {
        if (line.number > lastLine) {
          if (line.number === 1) ranges.push(firstLine.range(line.from));
          if (!line.text.trim()) ranges.push(blankLine.range(line.from));
          if (standaloneImage.test(line.text)) ranges.push(imageLine.range(line.from));
          if (line.number < doc.lines && hasHardBreak(line.text)) {
            ranges.push(softLine.range(line.from));
            if (hasBreakMarker(line.text) &&
                !selection.ranges.some(cursor => cursor.from <= line.to && cursor.to >= line.to - 1)) {
              ranges.push(breakMarker.range(line.to - 1, line.to));
            }
          }
          lastLine = line.number;
        }
        if (line.number === doc.lines) break;
        line = doc.line(line.number + 1);
      }
    }
    return Decoration.set(ranges, true);
  }
}, { decorations: value => value.decorations });

export const softBreakExtension = [
  spacing,
  Prec.highest(keymap.of([
    { key: "Shift-Enter", run: insertSoftBreak },
    { key: "Backspace", run: joinSoftBreak },
  ])),
];

export { hasHardBreak };
