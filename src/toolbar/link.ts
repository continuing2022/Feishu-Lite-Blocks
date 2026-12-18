import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { Modal, Notice, type App } from "obsidian";
import { editorFile } from "../editor-context";
import { linkTarget } from "./inline-format";

export function editLink(app: App, view: EditorView) {
  const state = view.state;
  const target = linkTarget(state);
  if (!target) return;
  const { from, to, label, url } = target;
  const modal = new Modal(app);
  modal.titleEl.textContent = url === null ? "添加链接" : "编辑链接";
  const form = modal.contentEl.createEl("form", { cls: "feishu-link-form" });
  const input = form.createEl("input", { type: "text", placeholder: "输入或粘贴链接地址" });
  input.setAttribute("aria-label", "链接地址");
  input.value = url ?? "";
  input.required = true;
  function save(address: string | null) {
    modal.close();
    if (view.state.doc !== state.doc || view.state.readOnly || editorFile(state) !== editorFile(view.state)) return;
    const start = from + Number(address !== null);
    view.focus();
    view.dispatch({ changes: { from, to, insert: address === null ? label : `[${label}](${address})` },
      selection: EditorSelection.single(start, start + label.length), userEvent: "input.format.link" });
  }
  if (url !== null) {
    const remove = form.createEl("button", { text: "取消链接" });
    remove.type = "button";
    remove.onclick = () => save(null);
  }
  form.createEl("button", { text: "确定", cls: "mod-cta" }).type = "submit";
  form.onsubmit = event => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value || /^(javascript|data|vbscript):/i.test(value.replace(/\s/g, ""))) {
      new Notice("请输入有效的链接地址");
      return;
    }
    const address = value.replace(/[\s()<>\\]/g, c =>
      c === "(" ? "%28" : c === ")" ? "%29" : encodeURIComponent(c));
    save(address);
  };
  modal.open();
  input.focus();
  input.select();
}
