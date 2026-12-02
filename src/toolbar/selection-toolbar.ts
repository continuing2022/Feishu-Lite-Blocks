import { EditorSelection, EditorState, StateEffect, StateField } from "@codemirror/state";
import { EditorView, keymap, showTooltip, repositionTooltips, type Tooltip } from "@codemirror/view";
import { editorLivePreviewField, setIcon, type App } from "obsidian";
import { isLivePreview } from "../editor-context";
import { colorTransaction } from "./text-color";

const colors = [
  ["红色", "#d83931"], ["橙色", "#c25705"], ["绿色", "#25834b"],
  ["蓝色", "#3370ff"], ["紫色", "#8654da"], ["灰色", "#787d86"],
];
const dismiss = StateEffect.define<null>();
const dismissed = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    if (tr.effects.some(effect => effect.is(dismiss))) return true;
    return tr.selection || tr.docChanged ? false : value;
  },
});

export function selectionToolbarExtension(app: App) {
  // Obsidian exposes its built-in editor commands through this runtime API.
  const commands = (app as App & { commands: { executeCommandById(id: string): boolean } }).commands;
  function toggleFormat(view: EditorView, command: string) {
    view.focus();
    const range = view.state.selection.main;
    const line = view.state.doc.lineAt(range.from);
    const before = line.text.slice(0, range.from - line.from);
    const after = line.text.slice(range.to - line.from);
    const tag = command === "toggle-bold" ? "strong" : "s";
    const open = `<${tag}>`, close = `</${tag}>`;
    // Live Preview displays Markdown inside inline HTML widgets literally.
    const inColor = /<span style="color: #[\da-f]{6}">(?:(?!<\/?span\b).)*$/i.test(before) &&
        /^(?:(?!<\/?span\b).)*<\/span>/.test(after);
    const inHtmlFormat = /(?:<strong>|<s>)$/.test(before) && /^(?:<\/strong>|<\/s>)/.test(after);
    if (view.state.doc.lineAt(range.to).from === line.from && (inColor || inHtmlFormat)) {
      const selected = view.state.sliceDoc(range.from, range.to);
      const innerOpen = before.match(/(?:<strong>|<s>)*$/)![0];
      const innerClose = after.match(/^(?:<\/strong>|<\/s>)*/)![0];
      const at = innerOpen.indexOf(open), end = innerClose.lastIndexOf(close);
      const remove = at >= 0 && end >= 0;
      const start = remove ? range.from - innerOpen.length + at : range.from;
      const finish = remove ? range.to + end + close.length : range.to;
      const insert = remove
        ? innerOpen.slice(at + open.length) + selected + innerClose.slice(0, end)
        : open + selected + close;
      const shift = remove ? -open.length : open.length;
      view.dispatch({ changes: { from: start, to: finish, insert },
        selection: EditorSelection.single(range.anchor + shift, range.head + shift),
        userEvent: "input.format" });
      return;
    }
    commands.executeCommandById("editor:" + command);
  }

  function create(view: EditorView) {
    const doc = view.dom.ownerDocument;
    const dom = doc.createElement("div");
    dom.className = "feishu-selection-toolbar";
    dom.setAttribute("role", "toolbar");
    dom.setAttribute("aria-label", "文本格式");
    dom.addEventListener("mousedown", event => event.preventDefault());

    function button(parent: HTMLElement, label: string, action: () => void) {
      const el = doc.createElement("button");
      el.type = "button";
      el.title = label;
      el.setAttribute("aria-label", label);
      el.addEventListener("click", action);
      parent.append(el);
      return el;
    }

    const formats: { control: HTMLButtonElement; marker: string; tag: string }[] = [];
    for (const [label, icon, command, marker, tag] of [
      ["加粗", "bold", "toggle-bold", "**", "<strong>"], ["删除线", "strikethrough", "toggle-strikethrough", "~~", "<s>"],
    ]) {
      const control = button(dom, label, () => toggleFormat(view, command));
      setIcon(control, icon);
      formats.push({ control, marker, tag });
    }
    const palette = doc.createElement("div");
    palette.className = "feishu-selection-colors";
    palette.hidden = true;
    const picker = button(dom, "文字颜色", () => {
      palette.hidden = !palette.hidden;
      picker.setAttribute("aria-expanded", String(!palette.hidden));
      repositionTooltips(view);
    });
    picker.setAttribute("aria-expanded", "false");
    setIcon(picker, "baseline");
    dom.append(palette);
    for (const [label, color] of [["默认颜色", ""], ...colors]) {
      const swatch = button(palette, label, () => {
        const transaction = colorTransaction(view.state, color || null);
        palette.hidden = true;
        picker.setAttribute("aria-expanded", "false");
        view.focus();
        if (transaction) view.dispatch(transaction);
        repositionTooltips(view);
      });
      if (color) swatch.style.setProperty("--swatch", color);
      else setIcon(swatch, "rotate-ccw");
    }
    dom.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      view.focus();
      view.dispatch({ effects: dismiss.of(null) });
    });
    function refresh() {
      const { from, to } = view.state.selection.main;
      const line = view.state.doc.lineAt(from);
      const before = line.text.slice(0, from - line.from);
      const tags = before.match(/(?:<strong>|<s>)*$/)![0];
      for (const { control, marker, tag } of formats) {
        const marked = before.endsWith(marker) && view.state.sliceDoc(to, to + marker.length) === marker;
        control.setAttribute("aria-pressed", String(tags.includes(tag) || marked));
      }
    }
    return { dom, offset: { x: 0, y: 5 }, mount: refresh, update: refresh };
  }

  return [dismissed, showTooltip.compute(
    ["selection", dismissed, editorLivePreviewField, EditorState.readOnly, EditorView.editable],
    (state): Tooltip | null => {
      const range = state.selection.main;
      if (range.empty || state.selection.ranges.length !== 1 || !isLivePreview(state) ||
          state.readOnly || !state.facet(EditorView.editable) || state.field(dismissed)) return null;
      return { pos: range.head, above: true, create };
    }),
    keymap.of([{ key: "Escape", run(view) {
      if (!view.state.facet(showTooltip).some(t => t?.create === create)) return false;
      view.dispatch({ effects: dismiss.of(null) });
      return true;
    } }]),
  ];
}
