import type { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import {
  editorInfoField, MarkdownView, setIcon, setTooltip,
  type TAbstractFile, type TFile, type WorkspaceLeaf,
} from "obsidian";
import type FeishuLiteBlocks from "../main";
import { parseToc, sameTocShape, type TocDocument, type TocHeading } from "./headings";

const compactContentWidth = 880;
const compactWindowWidth = 960;
const resizeHysteresis = 8;
const hoverOpenDelayMs = 80;
const hoverCloseDelayMs = 150;
const svgNs = "http://www.w3.org/2000/svg";

function drawOutlineIcon(parent: HTMLElement): void {
  const doc = parent.ownerDocument;
  const svg = doc.createElementNS(svgNs, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  const path = doc.createElementNS(svgNs, "path");
  path.setAttribute("d", "M2.5 3H12.5M5.5 6.5H13.5M5.5 10H11.5M2.5 13.5H10.5");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.5");
  path.setAttribute("stroke-linecap", "round");
  svg.append(path);
  parent.append(svg);
}

function findHeadingAtLine(headings: TocHeading[], topLine: number, hasTitle: boolean): number {
  let active = hasTitle ? -1 : 0;
  for (let i = 0; i < headings.length; i++) {
    if (headings[i].line <= topLine) active = i;
    else break;
  }
  return active;
}

class NoteToc {
  private readonly document: Document;
  private readonly window: Window & typeof globalThis;
  private readonly triggerEl: HTMLButtonElement;
  private readonly tocEl: HTMLElement;
  private readonly collapseEl: HTMLButtonElement;
  private readonly listEl: HTMLElement;
  private readonly resizeObserver: ResizeObserver;

  private doc: TocDocument | null = null;
  private currentFile: TFile | null = null;
  private titleRow: HTMLButtonElement | null = null;
  private headingRows: HTMLButtonElement[] = [];
  private activeIndex = -2;
  private lockedIndex: number | null = null;

  private dockedOpen: boolean;
  private popupOpen = false;
  private hoverPreview = false;
  private pointerOverTrigger = false;
  private pointerOverToc = false;
  private suppressHover = false;
  private isCompact = false;
  private initialized = false;
  private listeningPopup = false;
  private scrollSpyPending = false;

  private scrollSpyFrame: number | null = null;
  private refreshTimer: number | null = null;
  private lockTimer: number | null = null;
  private hoverOpenTimer: number | null = null;
  private hoverCloseTimer: number | null = null;

  constructor(
    readonly view: MarkdownView,
    private readonly enabled: () => boolean,
    initialDockedOpen: boolean,
    private readonly getEditorView: () => EditorView | undefined,
    private readonly onDockedToggle: (open: boolean) => void,
  ) {
    this.dockedOpen = initialDockedOpen;
    this.document = view.containerEl.ownerDocument;
    this.window = this.document.defaultView as Window & typeof globalThis;

    this.view.contentEl.classList.add("feishu-toc-host");

    this.triggerEl = this.document.createElement("button");
    this.triggerEl.type = "button";
    this.triggerEl.className = "feishu-toc-trigger";
    this.triggerEl.setAttribute("aria-label", "展开目录");
    this.triggerEl.setAttribute("aria-expanded", "false");
    drawOutlineIcon(this.triggerEl);
    setTooltip(this.triggerEl, "展开目录", { placement: "top", delay: 100 });
    this.triggerEl.addEventListener("mousedown", event => event.preventDefault());
    this.triggerEl.addEventListener("click", () => this.open());
    this.triggerEl.addEventListener("pointerenter", this.onTriggerPointerEnter);
    this.triggerEl.addEventListener("pointerleave", this.onTriggerPointerLeave);

    this.tocEl = this.document.createElement("aside");
    this.tocEl.className = "feishu-toc";
    this.tocEl.setAttribute("aria-label", "文档目录");
    this.tocEl.addEventListener("pointerenter", this.onTocPointerEnter);
    this.tocEl.addEventListener("pointerleave", this.onTocPointerLeave);

    const headerEl = this.document.createElement("div");
    headerEl.className = "feishu-toc-header";

    this.collapseEl = this.document.createElement("button");
    this.collapseEl.type = "button";
    this.collapseEl.className = "feishu-toc-collapse";
    this.collapseEl.setAttribute("aria-label", "收起目录");
    this.collapseEl.setAttribute("aria-expanded", "true");
    setIcon(this.collapseEl, "chevrons-left");
    setTooltip(this.collapseEl, "收起目录", { placement: "top", delay: 100 });
    this.collapseEl.addEventListener("mousedown", event => event.preventDefault());
    this.collapseEl.addEventListener("click", this.onCollapseClick);
    headerEl.append(this.collapseEl);

    this.listEl = this.document.createElement("nav");
    this.listEl.className = "feishu-toc-list";
    this.listEl.setAttribute("aria-label", "目录导航");
    this.listEl.addEventListener("mousedown", event => {
      if ((event.target as Element | null)?.closest("button")) event.preventDefault();
    });

    this.tocEl.append(headerEl, this.listEl);
    this.view.contentEl.append(this.triggerEl, this.tocEl);

    this.resizeObserver = new this.window.ResizeObserver(() => this.measureLayout());
    this.resizeObserver.observe(this.view.contentEl);
    this.window.addEventListener("resize", this.measureLayout);
    this.window.addEventListener("blur", this.resetHoverPreview);
    this.document.documentElement.addEventListener("pointerleave", this.resetHoverPreview);
    this.view.contentEl.addEventListener("scroll", this.onContentScroll, { capture: true, passive: true });
    this.view.contentEl.addEventListener("wheel", this.onManualScrollInput, { capture: true, passive: true });
    this.view.contentEl.addEventListener("touchmove", this.onManualScrollInput, { capture: true, passive: true });

    this.measureLayout();
    this.refreshContent();
  }

  destroy(): void {
    this.togglePopupListeners(false);
    this.clearHoverTimers();
    this.resizeObserver.disconnect();
    this.window.removeEventListener("resize", this.measureLayout);
    this.window.removeEventListener("blur", this.resetHoverPreview);
    this.document.documentElement.removeEventListener("pointerleave", this.resetHoverPreview);
    this.view.contentEl.removeEventListener("scroll", this.onContentScroll, true);
    this.view.contentEl.removeEventListener("wheel", this.onManualScrollInput, true);
    this.view.contentEl.removeEventListener("touchmove", this.onManualScrollInput, true);
    if (this.scrollSpyFrame !== null) this.window.cancelAnimationFrame(this.scrollSpyFrame);
    if (this.refreshTimer !== null) this.window.clearTimeout(this.refreshTimer);
    if (this.lockTimer !== null) this.window.clearTimeout(this.lockTimer);
    this.view.contentEl.classList.remove("feishu-toc-host", "feishu-toc-docked");
    this.triggerEl.remove();
    this.tocEl.remove();
    this.getEditorView()?.requestMeasure();
  }

  open(): void {
    if (!this.enabled() || !this.view.file) return;
    this.clearHoverTimers();
    this.hoverPreview = false;
    this.suppressHover = false;
    this.measureLayout();
    if (this.isCompact) {
      this.popupOpen = true;
      this.applyLayout();
    } else if (!this.dockedOpen) {
      this.dockedOpen = true;
      this.applyLayout();
      this.onDockedToggle(true);
    } else {
      this.applyLayout();
    }
  }

  close(): void {
    this.clearHoverTimers();
    const hadPreview = this.hoverPreview;
    this.hoverPreview = false;
    if (this.isCompact) {
      if (!this.popupOpen && !hadPreview) return;
      this.popupOpen = false;
      this.applyLayout();
    } else if (this.dockedOpen) {
      this.dockedOpen = false;
      this.applyLayout();
      this.onDockedToggle(false);
    } else if (hadPreview) {
      this.applyLayout();
    }
  }

  toggle(): void {
    this.measureLayout();
    if (this.isManuallyOpen()) this.close();
    else this.open();
  }

  setDockedOpen(open: boolean): void {
    this.dockedOpen = open;
    if (open) {
      this.clearHoverTimers();
      this.hoverPreview = false;
    }
    if (!this.enabled()) {
      this.popupOpen = false;
      this.hoverPreview = false;
      this.clearHoverTimers();
    }
    this.applyLayout();
  }

  measureLayout = (): void => {
    const width = this.view.contentEl.clientWidth;
    if (width <= 0) {
      if (!this.initialized) {
        this.isCompact = this.window.innerWidth < compactWindowWidth;
        this.applyLayout();
      }
      return;
    }

    const contentLimit = this.initialized && this.isCompact
      ? compactContentWidth + resizeHysteresis
      : compactContentWidth;
    const windowLimit = this.initialized && this.isCompact
      ? compactWindowWidth + resizeHysteresis
      : compactWindowWidth;
    const nextCompact = width < contentLimit || this.window.innerWidth < windowLimit;

    if (!this.initialized) {
      this.initialized = true;
      this.isCompact = nextCompact;
      if (nextCompact) this.popupOpen = false;
      this.applyLayout();
      return;
    }

    if (nextCompact !== this.isCompact) {
      this.clearHoverTimers();
      this.hoverPreview = false;
      if (nextCompact) {
        this.isCompact = true;
        this.popupOpen = false;
      } else {
        const promotePopup = this.popupOpen;
        this.isCompact = false;
        this.popupOpen = false;
        if (promotePopup && !this.dockedOpen) {
          this.dockedOpen = true;
          this.onDockedToggle(true);
        }
      }
      this.applyLayout();
    }
  };

  scheduleRefresh(delayMs = 0): void {
    if (this.refreshTimer !== null) {
      this.window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (delayMs <= 0) {
      this.refreshContent();
      return;
    }
    this.refreshTimer = this.window.setTimeout(() => {
      this.refreshTimer = null;
      this.refreshContent();
    }, delayMs);
  }

  refreshContent(): void {
    const file = this.view.file;
    if (this.currentFile !== file) {
      if (this.currentFile !== null) {
        if (this.isCompact) this.popupOpen = false;
        this.hoverPreview = false;
        this.clearHoverTimers();
      }
      this.currentFile = file;
      this.clearLockedIndex();
    }

    if (!file) {
      this.doc = null;
      this.listEl.replaceChildren();
      this.titleRow = null;
      this.headingRows = [];
      this.applyLayout();
      return;
    }

    const cm = this.getEditorView();
    const source = this.view.getMode() === "source" && cm
      ? cm.state.doc.toString()
      : this.view.getViewData();
    const nextDoc = parseToc(source, file.basename);
    const keepDom = sameTocShape(this.doc, nextDoc);
    this.doc = nextDoc;
    if (!keepDom) {
      this.renderList(nextDoc);
    }
    this.applyLayout();
    this.updateActiveHeading();
  }

  scheduleScrollSpy(): void {
    if (this.scrollSpyPending) return;
    this.scrollSpyPending = true;
    this.scrollSpyFrame = this.window.requestAnimationFrame(() => {
      this.scrollSpyPending = false;
      this.scrollSpyFrame = null;
      this.updateActiveHeading();
    });
  }

  private applyLayout(): void {
    const enabled = this.enabled() && Boolean(this.view.file);
    const manuallyOpen = this.isManuallyOpen();
    const showingPreview = enabled && !manuallyOpen && this.hoverPreview;
    const isOpen = enabled && (manuallyOpen || showingPreview);
    const isDocked = enabled && !this.isCompact && this.dockedOpen;
    const isPopup = enabled && ((this.isCompact && this.popupOpen) || showingPreview);

    const wasDocked = this.view.contentEl.classList.contains("feishu-toc-docked");
    this.view.contentEl.classList.toggle("feishu-toc-docked", isDocked);
    this.tocEl.hidden = !isOpen;
    this.tocEl.classList.toggle("is-popup", isPopup);
    this.tocEl.classList.toggle("is-preview", showingPreview);
    this.triggerEl.hidden = !enabled || manuallyOpen;
    this.triggerEl.classList.toggle("is-preview-active", showingPreview);
    this.triggerEl.setAttribute("aria-expanded", String(isOpen));
    this.collapseEl.setAttribute("aria-expanded", String(isOpen));

    this.togglePopupListeners(isPopup);

    if (wasDocked !== isDocked) {
      this.getEditorView()?.requestMeasure();
    }
    if (isOpen) {
      this.scheduleScrollSpy();
    }
  }

  private isManuallyOpen(): boolean {
    return this.isCompact ? this.popupOpen : this.dockedOpen;
  }

  private onCollapseClick = (event: MouseEvent): void => {
    this.close();
    if (event.detail > 0 && !this.triggerEl.hidden) {
      const rect = this.triggerEl.getBoundingClientRect();
      if (event.clientX >= rect.left && event.clientX <= rect.right &&
          event.clientY >= rect.top && event.clientY <= rect.bottom) {
        this.suppressHover = true;
      }
    }
  };

  private onTriggerPointerEnter = (event: PointerEvent): void => {
    if (event.pointerType === "touch") return;
    this.pointerOverTrigger = true;
    this.clearHoverCloseTimer();
    if (this.suppressHover || this.isManuallyOpen() || this.hoverPreview || !this.enabled() || !this.view.file) {
      return;
    }
    this.clearHoverOpenTimer();
    this.hoverOpenTimer = this.window.setTimeout(() => {
      this.hoverOpenTimer = null;
      if (!this.pointerOverTrigger || this.suppressHover || this.isManuallyOpen() ||
          !this.enabled() || !this.view.file) {
        return;
      }
      this.hoverPreview = true;
      this.applyLayout();
    }, hoverOpenDelayMs);
  };

  private onTriggerPointerLeave = (): void => {
    this.pointerOverTrigger = false;
    this.suppressHover = false;
    this.clearHoverOpenTimer();
    if (this.hoverPreview) this.scheduleHoverClose();
  };

  private onTocPointerEnter = (event: PointerEvent): void => {
    if (event.pointerType === "touch") return;
    this.pointerOverToc = true;
    this.clearHoverCloseTimer();
  };

  private onTocPointerLeave = (): void => {
    this.pointerOverToc = false;
    if (this.hoverPreview) this.scheduleHoverClose();
  };

  private scheduleHoverClose(): void {
    this.clearHoverCloseTimer();
    this.hoverCloseTimer = this.window.setTimeout(() => {
      this.hoverCloseTimer = null;
      if (!this.pointerOverTrigger && !this.pointerOverToc && this.hoverPreview) {
        this.hoverPreview = false;
        this.applyLayout();
      }
    }, hoverCloseDelayMs);
  }

  private resetHoverPreview = (): void => {
    this.pointerOverTrigger = false;
    this.pointerOverToc = false;
    this.suppressHover = false;
    this.clearHoverTimers();
    if (this.hoverPreview) {
      this.hoverPreview = false;
      this.applyLayout();
    }
  };

  private clearHoverOpenTimer(): void {
    if (this.hoverOpenTimer !== null) {
      this.window.clearTimeout(this.hoverOpenTimer);
      this.hoverOpenTimer = null;
    }
  }

  private clearHoverCloseTimer(): void {
    if (this.hoverCloseTimer !== null) {
      this.window.clearTimeout(this.hoverCloseTimer);
      this.hoverCloseTimer = null;
    }
  }

  private clearHoverTimers(): void {
    this.clearHoverOpenTimer();
    this.clearHoverCloseTimer();
  }

  private togglePopupListeners(active: boolean): void {
    if (active === this.listeningPopup) return;
    this.listeningPopup = active;
    if (active) {
      this.document.addEventListener("pointerdown", this.onDocumentPointerDown, true);
      this.document.addEventListener("keydown", this.onDocumentKeyDown, true);
    } else {
      this.document.removeEventListener("pointerdown", this.onDocumentPointerDown, true);
      this.document.removeEventListener("keydown", this.onDocumentKeyDown, true);
    }
  }

  private onDocumentPointerDown = (event: PointerEvent): void => {
    if (!this.popupOpen && !this.hoverPreview) return;
    const target = event.target as Node | null;
    if (target && (this.tocEl.contains(target) || this.triggerEl.contains(target))) return;
    this.popupOpen = false;
    this.hoverPreview = false;
    this.clearHoverTimers();
    this.applyLayout();
  };

  private onDocumentKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || (!this.popupOpen && !this.hoverPreview)) return;
    if (!this.isCompact && !this.hoverPreview) return;
    event.preventDefault();
    event.stopPropagation();
    this.popupOpen = false;
    this.hoverPreview = false;
    this.clearHoverTimers();
    this.applyLayout();
  };

  private onContentScroll = (event: Event): void => {
    const target = event.target as Node | null;
    if (target && this.tocEl.contains(target)) return;
    if (!this.tocEl.hidden) this.scheduleScrollSpy();
  };

  private onManualScrollInput = (event: Event): void => {
    const target = event.target as Node | null;
    if (target && this.tocEl.contains(target)) return;
    this.clearLockedIndex();
  };

  private renderList(doc: TocDocument): void {
    this.listEl.replaceChildren();
    this.titleRow = null;
    this.headingRows = [];
    this.activeIndex = -2;

    if (doc.title) {
      const row = this.createItemButton(doc.title, "feishu-toc-item feishu-toc-title", () => {
        this.jumpTo(-1);
      });
      this.titleRow = row;
      this.listEl.append(row);
    }

    if (!doc.headings.length) {
      const empty = this.document.createElement("div");
      empty.className = "feishu-toc-empty";
      empty.textContent = "添加标题后自动生成目录";
      this.listEl.append(empty);
      return;
    }

    doc.headings.forEach((heading, index) => {
      const row = this.createItemButton(heading.text, "feishu-toc-item", () => {
        this.jumpTo(index);
      });
      row.style.setProperty("--feishu-toc-depth", String(heading.depth));
      this.headingRows.push(row);
      this.listEl.append(row);
    });
  }

  private createItemButton(text: string, className: string, onClick: () => void): HTMLButtonElement {
    const button = this.document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = text;
    button.addEventListener("pointerenter", () => {
      button.title = button.scrollWidth > button.clientWidth ? text : "";
    });
    button.addEventListener("click", onClick);
    return button;
  }

  private jumpTo(index: number): void {
    if (!this.doc) return;
    const targetLine = index < 0 ? this.doc.titleLine : (this.doc.headings[index]?.line ?? 0);
    this.lockActiveIndex(index);

    if (this.view.getMode() === "preview") {
      this.view.previewMode.applyScroll(index < 0 ? 0 : targetLine);
      if (index < 0) {
        const scroller = this.previewScroller();
        if (scroller) scroller.scrollTop = 0;
      }
      return;
    }

    const cm = this.getEditorView();
    if (cm) {
      if (index < 0 && targetLine === 0) {
        cm.dispatch({ effects: EditorView.scrollIntoView(0, { y: "start" }) });
        this.window.requestAnimationFrame(() => {
          cm.scrollDOM.scrollTop = 0;
        });
      } else {
        const lineNo = Math.min(Math.max(1, targetLine + 1), cm.state.doc.lines);
        const docLine = cm.state.doc.line(lineNo);
        cm.dispatch({ effects: EditorView.scrollIntoView(docLine.from, { y: "start", yMargin: 20 }) });
      }
      return;
    }

    this.view.currentMode?.applyScroll(index < 0 ? 0 : targetLine);
  }

  private lockActiveIndex(index: number): void {
    this.lockedIndex = index;
    this.setActiveIndex(index);
    if (this.lockTimer !== null) this.window.clearTimeout(this.lockTimer);
    this.lockTimer = this.window.setTimeout(() => {
      this.lockTimer = null;
      this.lockedIndex = null;
    }, 420);
  }

  private clearLockedIndex(): void {
    this.lockedIndex = null;
    if (this.lockTimer !== null) {
      this.window.clearTimeout(this.lockTimer);
      this.lockTimer = null;
    }
  }

  private updateActiveHeading(): void {
    if (this.tocEl.hidden || !this.doc) return;
    this.setActiveIndex(this.computeActiveIndex());
  }

  private computeActiveIndex(): number {
    if (!this.doc || !this.doc.headings.length) return -1;
    if (this.lockedIndex !== null) return this.lockedIndex;

    const { headings } = this.doc;
    const hasTitle = Boolean(this.doc.title);
    if (this.view.getMode() === "preview") {
      const scroller = this.previewScroller();
      if (scroller && scroller.scrollTop <= 10 && hasTitle) return -1;
      const topLine = (this.view.previewMode.getScroll?.() ?? 0) + 0.8;
      return findHeadingAtLine(headings, topLine, hasTitle);
    }

    const cm = this.getEditorView();
    if (cm) {
      const { scrollTop } = cm.scrollDOM;
      if (scrollTop <= 10 && hasTitle) return -1;
      const viewportTop = cm.scrollDOM.getBoundingClientRect().top;
      const docY = viewportTop + 48 - cm.documentTop;
      if (docY < 0 && hasTitle) return -1;
      const block = cm.lineBlockAtHeight(Math.max(0, docY) / (cm.scaleY || 1));
      const topLine = cm.state.doc.lineAt(block.from).number - 1;
      return findHeadingAtLine(headings, topLine, hasTitle);
    }

    const topLine = (this.view.currentMode?.getScroll?.() ?? 0) + 0.8;
    return findHeadingAtLine(headings, topLine, hasTitle);
  }

  private setActiveIndex(index: number): void {
    if (index === this.activeIndex) return;
    this.activeIndex = index;

    if (this.titleRow) {
      const active = index < 0;
      this.titleRow.classList.toggle("is-active", active);
      if (active) this.ensureRowVisible(this.titleRow);
    }
    for (let i = 0; i < this.headingRows.length; i++) {
      const row = this.headingRows[i];
      const active = i === index;
      row.classList.toggle("is-active", active);
      if (active) this.ensureRowVisible(row);
    }
  }

  private ensureRowVisible(row: HTMLElement): void {
    const listRect = this.listEl.getBoundingClientRect();
    if (!listRect.height) return;
    const rowRect = row.getBoundingClientRect();
    if (rowRect.top < listRect.top) {
      this.listEl.scrollTop -= listRect.top - rowRect.top;
    } else if (rowRect.bottom > listRect.bottom) {
      this.listEl.scrollTop += rowRect.bottom - listRect.bottom;
    }
  }

  private previewScroller(): HTMLElement | null {
    return this.view.previewMode.containerEl.querySelector<HTMLElement>(".markdown-preview-view")
      ?? this.view.previewMode.containerEl;
  }
}

export class TocController {
  private readonly panels = new Map<WorkspaceLeaf, { view: MarkdownView; toc: NoteToc }>();
  private readonly byView = new WeakMap<MarkdownView, NoteToc>();
  private readonly editors = new WeakMap<MarkdownView, EditorView>();

  constructor(private readonly plugin: FeishuLiteBlocks) {
    const { workspace, metadataCache, vault } = plugin.app;
    plugin.registerEvent(workspace.on("layout-change", () => {
      this.syncLeaves();
      this.refreshAll();
    }));
    plugin.registerEvent(workspace.on("active-leaf-change", () => {
      this.syncLeaves();
      this.measureAll();
    }));
    plugin.registerEvent(workspace.on("file-open", () => {
      this.syncLeaves();
      this.refreshAll();
    }));
    plugin.registerEvent(workspace.on("resize", () => this.measureAll()));
    plugin.registerEvent(metadataCache.on("changed", file => this.refreshFile(file)));
    plugin.registerEvent(vault.on("rename", file => this.refreshFile(file)));
    plugin.registerEvent(vault.on("modify", file => this.refreshFile(file)));

    workspace.onLayoutReady(() => this.syncLeaves());
    this.syncLeaves();
  }

  extension(): Extension {
    const controller = this;
    return ViewPlugin.fromClass(class {
      private boundView: MarkdownView | null = null;

      constructor(view: EditorView) {
        this.bind(view);
      }

      update(update: ViewUpdate): void {
        this.bind(update.view);
        if (!this.boundView) return;
        const toc = controller.findByView(this.boundView);
        if (!toc) return;
        if (update.docChanged) {
          toc.scheduleRefresh(90);
        } else if (update.viewportChanged || update.geometryChanged) {
          toc.scheduleScrollSpy();
        }
      }

      destroy(): void {
        if (this.boundView) {
          controller.editors.delete(this.boundView);
          this.boundView = null;
        }
      }

      private bind(cmView: EditorView): void {
        const info = cmView.state.field(editorInfoField, false);
        const markdownView = info instanceof MarkdownView ? info : null;
        if (markdownView === this.boundView) return;
        if (this.boundView) controller.editors.delete(this.boundView);
        this.boundView = markdownView;
        if (markdownView) {
          controller.editors.set(markdownView, cmView);
          controller.findByView(markdownView)?.scheduleRefresh(0);
        }
      }
    });
  }

  toggleActive(): boolean {
    if (!this.plugin.settings.showToc) return false;
    const view = this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view || !view.file) return false;
    this.syncLeaves();
    const toc = this.findByView(view);
    if (!toc) return false;
    toc.toggle();
    return true;
  }

  syncSettings(): void {
    for (const { toc } of this.panels.values()) {
      toc.setDockedOpen(this.plugin.settings.tocOpen);
      toc.measureLayout();
      toc.scheduleRefresh(0);
    }
  }

  destroy(): void {
    for (const { view, toc } of this.panels.values()) {
      toc.destroy();
      this.byView.delete(view);
    }
    this.panels.clear();
  }

  findByView(view: MarkdownView): NoteToc | undefined {
    return this.byView.get(view);
  }

  private syncLeaves(): void {
    const activeLeaves = new Set<WorkspaceLeaf>();
    for (const leaf of this.plugin.app.workspace.getLeavesOfType("markdown")) {
      if (!(leaf.view instanceof MarkdownView)) continue;
      activeLeaves.add(leaf);
      const existing = this.panels.get(leaf);
      if (existing && existing.view === leaf.view) continue;
      if (existing) {
        existing.toc.destroy();
        this.byView.delete(existing.view);
      }
      const markdownView = leaf.view;
      const toc = new NoteToc(
        markdownView,
        () => this.plugin.settings.showToc,
        this.plugin.settings.tocOpen,
        () => this.editors.get(markdownView),
        open => this.handleDockedToggle(open),
      );
      this.panels.set(leaf, { view: markdownView, toc });
      this.byView.set(markdownView, toc);
    }

    for (const [leaf, entry] of this.panels) {
      if (!activeLeaves.has(leaf)) {
        entry.toc.destroy();
        this.byView.delete(entry.view);
        this.panels.delete(leaf);
      }
    }
  }

  private handleDockedToggle(open: boolean): void {
    for (const { toc } of this.panels.values()) {
      toc.setDockedOpen(open);
    }
    void this.plugin.saveTocOpen(open);
  }

  private measureAll(): void {
    for (const { toc } of this.panels.values()) {
      toc.measureLayout();
    }
  }

  private refreshAll(): void {
    for (const { toc } of this.panels.values()) {
      toc.measureLayout();
      toc.scheduleRefresh(0);
    }
  }

  private refreshFile(file: TAbstractFile): void {
    for (const { view, toc } of this.panels.values()) {
      if (view.file?.path === file.path) {
        toc.scheduleRefresh(40);
      }
    }
  }
}
