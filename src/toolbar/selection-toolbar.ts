import { EditorState, StateEffect, StateField, type TransactionSpec } from "@codemirror/state";
import { EditorView, keymap, showTooltip, repositionTooltips, type Tooltip, type ViewUpdate } from "@codemirror/view";
import { editorLivePreviewField, Notice, setIcon, type App } from "obsidian";
import { editorLineElement, isLivePreview, protectedLine } from "../editor-context";
import { inlineTransaction, linkTarget, selectionStyle, type ColorKey, type Mark } from "./inline-format";
import { blockTransaction, blockType } from "./block-format";
import { blockItems } from "./commands";
import { editLink } from "./link";

const colors = [
  ["红", "#d83931", "#fbb4b480"], ["橙", "#c25705", "#ffc38380"], ["黄", "#ad7900", "#ffdf5880"],
  ["绿", "#25834b", "#80dcaa70"], ["蓝", "#3370ff", "#89baff70"], ["紫", "#8654da", "#c29bff70"],
  ["灰", "#787d86", "#a5aab460"],
];
const dismiss = StateEffect.define<null>();
const dismissed = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    if (tr.effects.some(effect => effect.is(dismiss))) return true;
    return tr.selection || tr.docChanged ? false : value;
  },
});

function canFormat(view: EditorView) {
  const { state } = view;
  const { from, to } = state.selection.main;
  for (let pos = from; pos < to;) {
    const line = state.doc.lineAt(pos);
    if (editorLineElement(view, line)?.matches(protectedLine) ||
        /^\s*(?:```|~~~|\$\$|\|.*\||>\s*\[!)/.test(line.text)) return false;
    pos = line.to + 1;
  }
  return true;
}

export function selectionToolbarExtension(app: App, annotate?: (view: EditorView) => void) {
  const recent: { key: ColorKey; label: string; color: string }[] = [];
  function create(view: EditorView) {
    const doc = view.dom.ownerDocument;
    const dom = doc.createElement("div");
    dom.className = "feishu-selection-toolbar";
    dom.setAttribute("role", "toolbar");
    dom.setAttribute("aria-label", "文本格式");
    dom.addEventListener("mousedown", event => event.preventDefault());

    function button(parent: HTMLElement, label: string, action: () => void, icon?: string) {
      const el = doc.createElement("button");
      el.type = "button";
      el.title = label;
      el.setAttribute("aria-label", label);
      el.addEventListener("click", action);
      if (icon) setIcon(el, icon);
      parent.append(el);
      return el;
    }

    const panel = doc.createElement("div");
    panel.className = "feishu-format-panel";
    panel.hidden = true;
    let active: HTMLButtonElement | null = null;
    function toggle(control: HTMLButtonElement | null) {
      active?.setAttribute("aria-expanded", "false");
      active = active === control ? null : control;
      active?.setAttribute("aria-expanded", "true");
      panel.hidden = !active;
      panel.replaceChildren();
      repositionTooltips(view);
      return Boolean(active);
    }
    function apply(make: () => TransactionSpec | null) {
      toggle(null);
      view.focus();
      if (!canFormat(view)) {
        new Notice("选区含有特殊内容块，请单独选择普通文本");
        return;
      }
      const transaction = make();
      if (transaction) view.dispatch(transaction);
    }

    const block = button(dom, "转换段落格式", () => {
      if (!toggle(block)) return;
      panel.className = "feishu-format-panel feishu-block-options";
      for (const item of blockItems) {
        const option = button(panel, item.label, () => apply(() => blockTransaction(view.state, item.action)));
        option.textContent = item.label;
        option.setAttribute("aria-pressed", String(item.action === currentBlock()));
      }
    });
    block.className = "feishu-format-type";
    block.setAttribute("aria-expanded", "false");
    function currentBlock() {
      return blockType(view.state.doc.lineAt(view.state.selection.main.from).text);
    }

    const formats = new Map<Mark, HTMLButtonElement>();
    for (const [key, label, icon] of [
      ["bold", "加粗", "bold"], ["italic", "斜体", "italic"], ["underline", "下划线", "underline"],
      ["strike", "删除线", "strikethrough"], ["code", "行内代码", "code"],
    ] as const) {
      formats.set(key, button(dom, label, () => apply(() => inlineTransaction(view.state, key)), icon));
    }

    function palette(control: HTMLButtonElement, first: ColorKey) {
      if (!toggle(control)) return;
      panel.className = "feishu-format-panel feishu-selection-colors";
      const current = selectionStyle(view.state);
      function heading(label: string) {
        const title = doc.createElement("div");
        title.className = "feishu-toolbar-label";
        title.textContent = label;
        panel.append(title);
      }
      function swatch(key: ColorKey, label: string, color: string) {
        const el = button(panel, label, () => {
          if (color) {
            const i = recent.findIndex(r => r.color === color);
            if (i >= 0) recent.splice(i, 1);
            recent.unshift({ key, label, color });
            recent.length = Math.min(8, recent.length);
          }
          apply(() => inlineTransaction(view.state, key, color));
        });
        el.setAttribute("aria-pressed", String((current[key] ?? "") === color));
        if (!color) setIcon(el, "rotate-ccw");
        else {
          el.style.setProperty("--swatch", color);
          el.className = key === "color" ? "feishu-ink" : "feishu-fill";
          if (key === "color") el.textContent = "A";
        }
      }
      for (const key of [first, first === "color" ? "background" : "color"] as const) {
        const title = key === "color" ? "文字颜色" : "背景颜色";
        heading(title);
        swatch(key, key === "color" ? "默认颜色" : "清除背景颜色", "");
        for (const [name, ink, fill] of colors) {
          swatch(key, name + "色" + (key === "color" ? "文字" : "背景"), key === "color" ? ink : fill);
        }
      }
      if (recent.length) {
        heading("最近使用");
        recent.forEach(item => swatch(item.key, item.label, item.color));
      }
    }
    const ink = button(dom, "文字颜色", () => palette(ink, "color"), "baseline");
    const fill = button(dom, "背景颜色", () => palette(fill, "background"), "highlighter");
    for (const control of [ink, fill]) {
      control.setAttribute("aria-expanded", "false");
      control.title += "（Shift + 点击复用上次颜色）";
      control.addEventListener("click", event => {
        if (!event.shiftKey) return;
        const last = recent.find(r => r.key === (control === ink ? "color" : "background"));
        if (!last) return;
        event.stopImmediatePropagation();
        apply(() => inlineTransaction(view.state, last.key, last.color));
      }, true);
    }
    const link = button(dom, "添加或编辑链接", () => {
      toggle(null);
      if (canFormat(view)) editLink(app, view);
      else new Notice("请选择普通文本添加链接");
    }, "link");
    if (annotate) button(dom, "添加或编辑注解", () => {
      toggle(null);
      if (canFormat(view)) annotate(view);
      else new Notice("请选择普通文本添加注解");
    }, "message-square-text");
    button(dom, "清除文字格式", () => apply(() => inlineTransaction(view.state, "clear")), "eraser");
    dom.append(panel);

    function refresh() {
      const style = selectionStyle(view.state);
      const type = currentBlock();
      const item = blockItems.find(item => item.action === type)!;
      block.textContent = (/^h\d$/.test(item.action) ? item.icon : item.label) + " ▾";
      for (const [key, control] of formats) control.setAttribute("aria-pressed", String(Boolean(style[key])));
      ink.style.color = style.color ?? "";
      fill.style.backgroundColor = style.background ?? "";
      const target = linkTarget(view.state);
      link.disabled = !target;
      link.setAttribute("aria-pressed", String(target?.url != null));
    }
    return { dom, offset: { x: 0, y: 5 }, mount: refresh, update(update: ViewUpdate) {
      if (update.selectionSet || update.docChanged) {
        if (active) toggle(null);
        refresh();
      }
    } };
  }

  return [dismissed, showTooltip.compute(
    ["selection", dismissed, ...(annotate ? [editorLivePreviewField] : []), EditorState.readOnly, EditorView.editable],
    (state): Tooltip | null => {
      const range = state.selection.main;
      if (range.empty || state.selection.ranges.length !== 1 || (annotate && !isLivePreview(state)) ||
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
