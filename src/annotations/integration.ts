import type { EditorState, Range } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin } from "@codemirror/view";
import { MarkdownRenderChild, Notice, type App, type MarkdownPostProcessorContext } from "obsidian";
import { editorFile, isLivePreview } from "../editor-context";
import { anchors, findUnique, replacement, targetFor, updateSource, type Target } from "./annotation";
import { AnnotationUI, type Save } from "./popup";

const stale = "原文已变化或存在重复注解，请重新选择原文后再试";

function canEdit(view: EditorView) {
  return isLivePreview(view.state) && !view.state.readOnly && view.state.facet(EditorView.editable);
}

function editorSave(view: EditorView, target: Target): Save {
  const { doc } = view.state, file = editorFile(view.state);
  return async note => {
    if (!view.dom.isConnected || !canEdit(view) || doc !== view.state.doc || file !== editorFile(view.state)) {
      throw new Error(stale);
    }
    const insert = replacement(target, note);
    view.dispatch({ changes: { from: target.from, to: target.to, insert },
      selection: { anchor: target.from + insert.length }, userEvent: "input.format.annotation" });
  };
}

export function editSelection(ui: AnnotationUI, view: EditorView) {
  const { state } = view;
  const { from, to } = state.selection.main;
  const line = state.doc.lineAt(from);
  const target = targetFor(line.text, line.from, from, to);
  if (!target || !canEdit(view) || state.selection.ranges.length !== 1) {
    new Notice("请在同一段内选择连续的普通文字，避开链接、格式标记和已有注解边界");
    return;
  }
  ui.edit(target.body, target.existing, editorSave(view, target));
}

// Obsidian reveals the entire HTML tag even when the caret is just outside
// it. Keep the boundary compact, but allow source edits inside the tag.
function boundaryMarks(state: EditorState) {
  const cursor = state.selection.main;
  if (!isLivePreview(state) || !cursor.empty) return Decoration.none;
  const line = state.doc.lineAt(cursor.head);
  if (!line.text.includes("data-feishu-id=")) return Decoration.none;
  const marks: Range<Decoration>[] = [];
  const syntax = Decoration.mark({ class: "feishu-note-syntax" });
  for (const note of anchors(line.text, line.from)) {
    if (!note.body || (cursor.head !== note.from && cursor.head !== note.to)) continue;
    const end = note.to - "</span>".length;
    const start = end - note.body.length;
    marks.push(syntax.range(note.from, start), Decoration.mark({ class: "feishu-note-boundary", attributes: {
      "data-feishu-id": note.id, "data-feishu-state": note.state, "data-feishu-note": note.text,
    } }).range(start, end), syntax.range(end, note.to));
  }
  return Decoration.set(marks);
}

export function annotationExtension(ui: AnnotationUI) {
  return ViewPlugin.define(view => {
    const events = ui.bind(view.contentDOM, anchor => {
      const row = anchor.closest(".cm-line");
      if (!isLivePreview(view.state) || row?.parentElement !== view.contentDOM) return null;
      const line = view.state.doc.lineAt(view.posAtDOM(row));
      const note = findUnique(line.text, anchor.dataset.feishuId!, line.from);
      if (!note) return null;
      return { note, save: canEdit(view) ? editorSave(view, note) : undefined };
    });
    return {
      decorations: boundaryMarks(view.state),
      update(update) {
        if (update.docChanged || update.selectionSet || isLivePreview(update.startState) !== isLivePreview(update.state)) {
          this.decorations = boundaryMarks(update.state);
        }
        if (update.docChanged || update.viewportChanged || !isLivePreview(update.state)) events.reset();
      },
      destroy: events.destroy,
    };
  }, { decorations: value => value.decorations });
}

export function readingAnnotations(app: App, ui: AnnotationUI) {
  return (element: HTMLElement, context: MarkdownPostProcessorContext) => {
    if (!element.querySelector("span[data-feishu-id]")) return;
    const child = new MarkdownRenderChild(element);
    const events = ui.bind(element, anchor => {
      const file = app.vault.getFileByPath(context.sourcePath);
      const info = context.getSectionInfo(element);
      if (!file || !info) return null;
      const note = findUnique(info.text, anchor.dataset.feishuId!);
      if (!note) return null;
      const save: Save = async next => {
        await app.vault.process(file, source => {
          const updated = updateSource(source, note, next);
          if (updated === null) throw new Error(stale);
          return updated;
        });
      };
      return { note, save };
    });
    child.register(events.destroy);
    context.addChild(child);
  };
}
