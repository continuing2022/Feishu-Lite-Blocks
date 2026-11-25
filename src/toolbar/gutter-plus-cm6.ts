import { MapMode, Prec } from "@codemirror/state";
import { BlockType, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { Notice, setIcon, type App, type TFile } from "obsidian";
import { editorFile, editorLineElement, isLivePreview, protectedLine } from "../editor-context";
import type { FeishuSettings } from "../settings";
import {
  applyAction, chooseFiles, importAttachments, insertBlock, insertTable,
  type InsertTarget, type ToolbarAction,
} from "./actions";
import { ToolbarMenu, type MenuAnchor } from "./toolbar-menu";

interface PendingImport {
  target: InsertTarget;
  note: TFile;
  abort: AbortController;
}

interface MenuState {
  menu: ToolbarMenu;
  target: InsertTarget;
  note: TFile;
}

class GutterToolbar {
  private readonly document: Document;
  private readonly window: Window;
  private readonly plus: HTMLButtonElement;
  private hovered: number | null = null;
  private overPlus = false;
  private plusTarget: number | null = null;
  private menuState: MenuState | null = null;
  private readonly imports = new Set<PendingImport>();

  constructor(
    private readonly view: EditorView,
    private readonly app: App,
    private readonly settings: () => FeishuSettings,
  ) {
    this.document = view.dom.ownerDocument;
    this.window = this.document.defaultView!;
    this.plus = this.document.createElement("button");
    this.plus.className = "feishu-gutter-plus";
    this.plus.type = "button";
    this.plus.tabIndex = -1;
    this.plus.title = "插入块";
    this.plus.setAttribute("aria-label", "插入块");
    this.plus.setAttribute("aria-haspopup", "true");
    this.plus.setAttribute("aria-expanded", "false");
    setIcon(this.plus, "plus");
    this.document.body.append(this.plus);

    view.dom.addEventListener("pointermove", this.onPointerMove);
    view.dom.addEventListener("pointerleave", this.onPointerLeave);
    view.scrollDOM.addEventListener("scroll", this.onScroll, { passive: true });
    this.window.addEventListener("resize", this.measure);
    this.plus.addEventListener("mousedown", event => event.preventDefault());
    this.plus.addEventListener("click", this.onPlusClick);
    this.plus.addEventListener("pointerenter", () => { this.overPlus = true; });
    this.plus.addEventListener("pointerleave", () => {
      this.overPlus = false;
      this.hovered = null;
      this.measure();
    });
    this.measure();
  }

  update(update: ViewUpdate): void {
    const note = editorFile(update.state);
    const live = isLivePreview(update.state);
    if (update.docChanged) {
      if (this.hovered !== null) {
        this.hovered = update.changes.mapPos(this.hovered, 1, MapMode.TrackDel);
      }
      for (const pending of this.imports) {
        const { target } = pending;
        const mode = target.slash ? MapMode.TrackAfter : MapMode.TrackDel;
        const mapped = update.changes.mapPos(target.position, 1, mode);
        if (mapped === null) pending.abort.abort();
        else target.position = mapped;
      }
    }
    for (const pending of this.imports) {
      if (!live || pending.note !== note) pending.abort.abort();
    }
    if (this.menuState && (!live || this.menuState.note !== note || update.docChanged)) {
      this.close(live && this.menuState.note === note);
    }
    if (!live) this.hovered = null;
    if (update.docChanged || update.selectionSet || update.focusChanged || update.geometryChanged ||
        update.viewportChanged || live !== isLivePreview(update.startState)) {
      this.measure();
    }
  }

  destroy(): void {
    this.close(false);
    for (const pending of this.imports) pending.abort.abort();
    this.view.dom.removeEventListener("pointermove", this.onPointerMove);
    this.view.dom.removeEventListener("pointerleave", this.onPointerLeave);
    this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
    this.window.removeEventListener("resize", this.measure);
    this.plus.remove();
  }

  handleSlash(from: number, to: number, text: string): boolean {
    const { state } = this.view;
    if (text !== "/" || !this.settings().slashMenu || !isLivePreview(state) ||
        state.readOnly || this.view.composing || state.selection.ranges.length !== 1 ||
        !state.selection.main.empty || from !== to || !editorFile(state)) return false;

    const line = state.doc.lineAt(from);
    if (line.text.trim() || !this.canInsert(line.from)) return false;

    this.view.dispatch({
      changes: { from, insert: "/" },
      selection: { anchor: from + 1 },
      scrollIntoView: true,
      userEvent: "input.feishu-slash",
    });
    this.open({ position: from, slash: true });
    return true;
  }

  private canInsert(position: number): boolean {
    const line = editorLineElement(this.view, this.view.state.doc.lineAt(position));
    return Boolean(line && !line.matches(protectedLine));
  }

  private onPointerMove = (event: PointerEvent): void => {
    if (!isLivePreview(this.view.state) || !this.settings().showPlus || this.menuState) return;
    const scroll = this.view.scrollDOM.getBoundingClientRect();
    const target = event.target as HTMLElement | null;
    const row = target?.closest?.(".cm-line");
    let hovered: number | null = null;
    if (row?.parentElement === this.view.contentDOM) {
      if (!row.matches(protectedLine)) hovered = this.view.posAtDOM(row);
    } else if (this.view.scrollDOM.contains(target) && event.clientX >= scroll.left &&
               event.clientX <= this.view.contentDOM.getBoundingClientRect().left) {
      const height = event.clientY - this.view.documentTop;
      const block = this.view.elementAtHeight(height);
      if (block.type === BlockType.Text && height >= block.top && height < block.bottom && this.canInsert(block.from)) {
        hovered = block.from;
      }
    }
    if (hovered !== this.hovered) {
      this.hovered = hovered;
      this.measure();
    }
  };

  private onPointerLeave = (event: PointerEvent): void => {
    if (event.relatedTarget === this.plus || this.plus.contains(event.relatedTarget as Node | null)) return;
    this.hovered = null;
    this.measure();
  };

  private onScroll = (): void => {
    if (!this.menuState && !this.overPlus) this.hovered = null;
    this.measure();
  };

  private onPlusClick = (): void => {
    if (this.menuState) {
      this.close(true);
    } else if (this.plusTarget !== null) {
      const line = this.view.state.doc.lineAt(this.plusTarget);
      const cursor = this.view.state.selection.main.head;
      const position = cursor >= line.from && cursor <= line.to ? cursor : line.to;
      this.open({ position, slash: false });
    }
  };

  private measure = (): void => {
    this.view.requestMeasure({
      key: this,
      read: () => {
        const { state } = this.view;
        const menu = this.menuState;
        if (!isLivePreview(state) || state.readOnly || !editorFile(state)) return {};
        const active = state.doc.lineAt(state.selection.main.head);
        const options = this.settings();
        const plusTarget = menu
          ? (menu.target.slash ? null : menu.target.position)
          : this.hovered ?? (this.view.hasFocus && !active.text.trim() ? active.from : null);
        const viewport = this.view.scrollDOM.getBoundingClientRect();

        const plus = (() => {
          if (!options.showPlus || plusTarget === null) return;
          const current = state.doc.lineAt(plusTarget);
          const line = editorLineElement(this.view, current);
          if (!line || line.matches(protectedLine)) return;
          const rect = line.getBoundingClientRect();
          const padding = this.window.getComputedStyle(line);
          const top = rect.top + (parseFloat(padding.paddingTop) || 0);
          if (top + 24 < viewport.top || top > viewport.bottom) return;
          const left = Math.max(viewport.left + 2, rect.left - 32);
          return { left, top, bottom: top + 24, position: current.from };
        })();

        let anchor: MenuAnchor | undefined = plus;
        if (menu?.target.slash) {
          const rect = this.view.coordsAtPos(menu.target.position + 1);
          if (rect && rect.top < viewport.bottom && rect.bottom > viewport.top) anchor = rect;
          else anchor = undefined;
        }
        return { plus, anchor };
      },
      write: ({ plus, anchor }) => {
        this.plusTarget = plus?.position ?? null;
        this.plus.classList.toggle("is-visible", Boolean(plus));
        if (plus) {
          this.plus.style.left = `${plus.left}px`;
          this.plus.style.top = `${plus.top}px`;
        } else if (this.overPlus) {
          this.overPlus = false;
        }
        const menu = this.menuState;
        if (!menu) return;
        if (anchor) menu.menu.place(anchor, !menu.target.slash);
        else this.close(true);
      },
    });
  };

  private open(target: InsertTarget): void {
    const note = editorFile(this.view.state);
    if (!note || !this.canInsert(target.position)) return;
    const anchor = target.slash ? this.view.coordsAtPos(target.position + 1) : this.plus.getBoundingClientRect();
    this.close(false);
    const menu = new ToolbarMenu(
      this.document,
      target.slash ? null : this.plus,
      (action, table) => this.execute(action, table),
      () => this.close(true),
    );
    this.menuState = { menu, target, note };
    if (anchor) menu.place(anchor, !target.slash);
    menu.focus();
    this.measure();
  }

  private close(focus: boolean): void {
    if (!this.menuState) return;
    this.menuState.menu.destroy();
    this.menuState = null;
    if (focus) this.view.focus();
    this.measure();
  }

  private execute(action: ToolbarAction, table?: { rows: number; columns: number }): void {
    const menu = this.menuState;
    if (!menu) return;
    this.close(true);
    if (action === "images" || action === "files") {
      void this.insertAttachments(menu.target, menu.note, action === "images");
    } else if (action === "table") {
      if (table) insertTable(this.view, menu.target, table.rows, table.columns);
    } else {
      applyAction(this.view, menu.target, action);
    }
  }

  private async insertAttachments(target: InsertTarget, note: TFile, images: boolean): Promise<void> {
    const abort = new AbortController();
    const pending = { target, note, abort };
    this.imports.add(pending);
    try {
      const selected = await chooseFiles(this.document, images, abort.signal);
      if (!selected.length || abort.signal.aborted) return;
      const { links, failures } = await importAttachments(this.app, note, selected, images, abort.signal);
      if (links.length) {
        if (abort.signal.aborted || editorFile(this.view.state) !== note) {
          new Notice(`已保存 ${links.length} 个附件，原编辑位置已离开`);
        } else {
          insertBlock(this.view, target, links.join("\n"));
        }
      }
      if (failures.length) new Notice(`无法导入：${failures.join("、")}`);
    } finally {
      this.imports.delete(pending);
    }
  }
}

export function toolbarExtension(app: App, settings: () => FeishuSettings) {
  const plugin = ViewPlugin.fromClass(class extends GutterToolbar {
    constructor(view: EditorView) {
      super(view, app, settings);
    }
  });
  return [
    plugin,
    Prec.highest(EditorView.inputHandler.of((view, from, to, text) =>
      view.plugin(plugin)?.handleSlash(from, to, text) ?? false)),
  ];
}
