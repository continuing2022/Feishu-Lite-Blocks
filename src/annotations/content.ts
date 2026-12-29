import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { htmlToMarkdown, sanitizeHTMLToDom, type App } from "obsidian";
import { selectionToolbarExtension } from "../toolbar/selection-toolbar";
import { annotationHtml } from "./markdown";

export function renderAnnotation(container: HTMLElement, text: string) {
  container.classList.add("markdown-rendered", "feishu-note-text");
  container.replaceChildren();
  try {
    const fragment = sanitizeHTMLToDom(annotationHtml(text));
    // Match the block structure used by Obsidian's reading view, so typography
    // and per-block spacing follow the same plugin settings in both places.
    for (const block of Array.from(fragment.children)) {
      const el = container.createDiv({ cls: "el-" + block.localName });
      if (!el.previousElementSibling) el.classList.add("feishu-first-line");
      el.append(block);
    }
    if (!container.childElementCount) container.textContent = text;
  } catch {
    container.textContent = text;
  }
}

export function annotationEditor(app: App, form: HTMLFormElement, initial: string) {
  const host = form.createDiv({ cls: "feishu-note-editor" });
  const preview = form.createDiv({ cls: "feishu-note-preview" });
  preview.hidden = true;
  const editor = new EditorView({
    parent: host,
    doc: initial,
    extensions: [
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ "aria-label": "注解内容", "aria-multiline": "true" }),
      placeholder("写下你的疑问或理解，选中文字可设置格式…"),
      selectionToolbarExtension(app),
      history(),
      keymap.of([
        { key: "Mod-Enter", run() { form.requestSubmit(); return true; } },
        { key: "Shift-Enter", run(view) {
          view.dispatch(view.state.replaceSelection("\\\n"));
          return true;
        } },
        ...historyKeymap, ...defaultKeymap,
      ]),
      EditorView.domEventHandlers({
        paste(event, view) {
          const html = event.clipboardData?.getData("text/html");
          if (!html || !/<(?:table|h[1-6]|ul|ol|pre|blockquote|strong|em)\b/i.test(html)) return false;
          const text = htmlToMarkdown(html);
          if (!text.trim()) return false;
          view.dispatch(view.state.replaceSelection(text), { userEvent: "input.paste", scrollIntoView: true });
          return true;
        },
      }),
    ],
  });
  const text = () => editor.state.doc.toString();
  const toggle = form.createEl("button", { cls: "feishu-note-toggle", text: "预览" });
  toggle.type = "button";
  toggle.onclick = () => {
    const show = preview.hidden;
    preview.hidden = !show;
    host.hidden = show;
    toggle.textContent = show ? "继续编辑" : "预览";
    if (show) renderAnnotation(preview, text());
    else editor.focus();
  };
  return { text, toggle, focus() {
    if (!preview.hidden) toggle.click();
    editor.setRoot(host.ownerDocument);
    editor.focus();
  }, destroy() { editor.destroy(); } };
}
