import { Modal, Notice, setIcon, type App } from "obsidian";
import { statuses, type Annotation, type Status } from "./annotation";
import { annotationEditor, renderAnnotation } from "./content";

export type Save = (note: Annotation | null) => Promise<void>;
interface Entry {
  note: Annotation;
  save?: Save;
}

function statusSelect(parent: HTMLElement, state: Status) {
  const control = parent.createEl("select", { cls: "feishu-note-state" });
  control.setAttribute("aria-label", "理解状态");
  for (const [value, label] of Object.entries(statuses)) {
    control.createEl("option", { value, text: label });
  }
  control.value = state;
  control.dataset.state = state;
  return control;
}

export class AnnotationUI {
  private modal?: Modal;
  private card?: { owner: HTMLElement; close: () => void; pinned: boolean };

  constructor(private app: App) {}

  destroy() {
    this.card?.close();
    this.modal?.close();
  }

  edit(quote: string, existing: Annotation | undefined, save: Save) {
    this.destroy();
    const modal = this.modal = new Modal(this.app);
    modal.titleEl.textContent = existing ? "编辑注解" : "添加注解";
    const form = modal.contentEl.createEl("form", { cls: "feishu-note-form" });
    form.createDiv({ cls: "feishu-note-quote", text: quote });
    const input = annotationEditor(this.app, form, existing?.text ?? "");
    modal.onClose = () => {
      input.destroy();
      if (this.modal === modal) this.modal = undefined;
    };
    const actions = form.createDiv({ cls: "feishu-note-actions" });
    const status = statusSelect(actions, existing?.state ?? "question");
    status.onchange = () => { status.dataset.state = status.value; };
    actions.append(input.toggle);
    const cancel = actions.createEl("button", { text: "取消" });
    cancel.type = "button";
    cancel.onclick = () => modal.close();
    const submit = actions.createEl("button", { cls: "mod-cta", text: "保存" });
    submit.type = "submit";
    form.onsubmit = async e => {
      e.preventDefault();
      if (submit.disabled) return;
      const text = input.text();
      if (!text.trim()) {
        new Notice("请先写下注解内容");
        input.focus();
        return;
      }
      submit.disabled = true;
      try {
        await save({ id: existing?.id ?? crypto.randomUUID(), state: status.value as Status, text });
        modal.close();
      } catch (error) {
        new Notice(String(error));
        submit.disabled = false;
      }
    };
    modal.open();
    input.focus();
  }

  bind(owner: HTMLElement, resolve: (anchor: HTMLElement) => Entry | null) {
    const doc = owner.ownerDocument, win = doc.defaultView!;
    let timer = 0;
    const cancel = () => win.clearTimeout(timer);
    const selector = "span[data-feishu-id][data-feishu-note][data-feishu-state]";
    function anchorAt(event: MouseEvent) {
      const el = (event.target as Element)?.closest?.<HTMLElement>(selector);
      return el && owner.contains(el) && !el.closest("a, pre, code, .internal-embed") ? el : null;
    }

    const show = (anchor: HTMLElement, pin: boolean, x: number, y: number) => {
      cancel();
      if (!anchor.isConnected || this.modal || (!pin && this.card?.pinned)) return;
      // Copied markup can duplicate an ID. Still allow preview and copy,
      // but never write to an ambiguous location.
      const state = anchor.dataset.feishuState as Status;
      if (!Object.hasOwnProperty.call(statuses, state)) return;
      const { note, save }: Entry = resolve(anchor) ?? {
        note: { state, id: anchor.dataset.feishuId!, text: anchor.dataset.feishuNote! },
      };
      this.card?.close();
      const panel = doc.body.createDiv({ cls: "feishu-note-card" });
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-label", "我的注解");
      const header = panel.createDiv({ cls: "feishu-note-actions" });
      const status = statusSelect(header, note.state);
      status.disabled = !save;
      const quote = anchor.textContent ?? "";
      header.createDiv({ cls: "feishu-note-title", text: quote });
      const close = () => {
        cancel();
        panel.remove();
        anchor.classList.remove("feishu-note-open");
        doc.removeEventListener("pointerdown", outside, true);
        doc.removeEventListener("keydown", escape, true);
        doc.removeEventListener("scroll", scroll, true);
        win.removeEventListener("resize", close);
        this.card = undefined;
      };
      const outside = (e: Event) => {
        if (!panel.contains(e.target as Node) && !anchor.contains(e.target as Node)) close();
      };
      const escape = (e: KeyboardEvent) => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      };
      const scroll = (e: Event) => { if (!panel.contains(e.target as Node)) close(); };
      const card = this.card = { owner, close, pinned: pin };
      const button = (parent: HTMLElement, icon: string, label: string, action: () => void) => {
        const el = parent.createEl("button", { type: "button" });
        el.setAttribute("aria-label", label);
        setIcon(el, icon);
        el.onclick = action;
        return el;
      };
      button(header, "x", "关闭注解", close);
      const content = panel.createDiv();
      renderAnnotation(content, note.text);
      panel.classList.toggle("is-wide", note.text.length > 100 || !!content.querySelector("table, pre"));
      const actions = panel.createDiv({ cls: "feishu-note-actions" });
      if (!save) actions.createSpan({ text: "只读预览", cls: "feishu-note-title" });
      button(actions, "copy", "复制注解", async () => {
        try { await win.navigator.clipboard.writeText(note.text); new Notice("已复制注解"); }
        catch { new Notice("复制失败，请手动选择注解内容复制"); }
      });
      if (save) {
        const change = async (next: Annotation | null) => {
          close();
          try { await save(next); } catch (error) { new Notice(String(error)); }
        };
        status.onchange = () => change({ ...note, state: status.value as Status });
        const remove = button(actions, "trash-2", "删除注解", () => {
          if (remove.classList.contains("is-confirming")) { void change(null); return; }
          remove.classList.add("is-confirming");
          remove.textContent = "确认删除";
          remove.setAttribute("aria-label", "确认删除");
        });
        button(actions, "pencil", "编辑注解", () => this.edit(quote, note, save)).appendText("编辑");
      }
      anchor.classList.add("feishu-note-open");
      panel.onmouseenter = cancel;
      panel.onmouseleave = leave;
      const pinCard = () => { card.pinned = true; cancel(); };
      panel.onpointerdown = pinCard;
      panel.addEventListener("focusin", pinCard);
      doc.addEventListener("pointerdown", outside, true);
      doc.addEventListener("keydown", escape, true);
      doc.addEventListener("scroll", scroll, true);
      win.addEventListener("resize", close);
      const rect = Array.from(anchor.getClientRects()).find(r => x >= r.left && x <= r.right &&
        y >= r.top && y <= r.bottom) ?? anchor.getBoundingClientRect();
      const top = rect.bottom + 8;
      const below = win.innerHeight - top - 10;
      const above = rect.top - 18;
      const placeAbove = panel.offsetHeight > below && above > below;
      const space = placeAbove ? above : below;
      if (space >= 180 && panel.offsetHeight > space) panel.style.maxHeight = Math.floor(space) + "px";
      panel.style.left = Math.max(10, Math.min(x - 28, win.innerWidth - panel.offsetWidth - 10)) + "px";
      panel.style.top = Math.max(10, Math.min(win.innerHeight - panel.offsetHeight - 10,
        placeAbove ? rect.top - panel.offsetHeight - 8 : top)) + "px";
    };
    const leave = () => {
      cancel();
      const card = this.card;
      if (card?.owner === owner && !card.pinned) timer = win.setTimeout(card.close, 200);
    };
    const over = (e: MouseEvent) => {
      const anchor = anchorAt(e);
      if (!anchor || anchor.contains(e.relatedTarget as Node) || e.buttons) return;
      cancel();
      if (!anchor.classList.contains("feishu-note-open")) {
        timer = win.setTimeout(() => show(anchor, false, e.clientX, e.clientY), 250);
      }
    };
    const out = (e: MouseEvent) => {
      const anchor = anchorAt(e);
      if (anchor && !anchor.contains(e.relatedTarget as Node)) leave();
    };
    const down = (e: MouseEvent) => {
      // A boundary mark is editable text, so CodeMirror would move the caret
      // into its source and remove the click target before mouseup.
      if (!e.button && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey &&
          anchorAt(e)?.classList.contains("feishu-note-boundary")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const click = (e: MouseEvent) => {
      const anchor = anchorAt(e);
      if (!anchor || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !doc.getSelection()?.isCollapsed) return;
      show(anchor, true, e.clientX, e.clientY);
      // Obsidian otherwise expands the HTML widget into source on this same click.
      if (anchor.classList.contains("feishu-note-open")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    owner.addEventListener("mouseover", over);
    owner.addEventListener("mouseout", out);
    owner.addEventListener("mousedown", down, true);
    owner.addEventListener("click", click, true);
    const reset = () => {
      cancel();
      if (this.card?.owner === owner) this.card.close();
    };
    return { reset, destroy: () => {
      reset();
      owner.removeEventListener("mouseover", over);
      owner.removeEventListener("mouseout", out);
      owner.removeEventListener("mousedown", down, true);
      owner.removeEventListener("click", click, true);
    } };
  }
}
