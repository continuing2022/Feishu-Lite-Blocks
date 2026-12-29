import { MarkdownView, Plugin } from "obsidian";
import { annotationExtension, editSelection, readingAnnotations } from "./annotations/integration";
import { AnnotationUI } from "./annotations/popup";
import { alignEditorLayers } from "./editor-layers";
import { softBreakExtension } from "./line-break/soft-break-cm6";
import { splitReadingParagraphs } from "./line-break/reading-paragraph";
import { FeishuSettingTab, readSettings, type FeishuSettings } from "./settings";
import { TocController } from "./toc/toc-panel";
import { toolbarExtension } from "./toolbar/gutter-plus-cm6";
import { selectionToolbarExtension } from "./toolbar/selection-toolbar";

export default class FeishuLiteBlocks extends Plugin {
  settings: FeishuSettings = readSettings(null);
  private readonly documents = new Set<Document>();
  private toc: TocController | null = null;

  async onload(): Promise<void> {
    this.settings = readSettings(await this.loadData());
    this.documents.add(document);
    this.app.workspace.iterateAllLeaves(leaf => this.documents.add(leaf.view.containerEl.ownerDocument));
    this.applyStyles();
    this.toc = new TocController(this);

    this.registerEvent(this.app.workspace.on("window-open", (_workspaceWindow, window) => {
      this.documents.add(window.document);
      this.applyStyles();
    }));
    this.registerEvent(this.app.workspace.on("window-close", (_workspaceWindow, window) => {
      this.clearStyles(window.document.body);
      this.documents.delete(window.document);
    }));

    const annotations = new AnnotationUI(this.app);
    this.register(() => annotations.destroy());
    this.registerEditorExtension([
      alignEditorLayers,
      softBreakExtension,
      toolbarExtension(this.app, () => this.settings),
      selectionToolbarExtension(this.app, view => editSelection(annotations, view)),
      annotationExtension(annotations),
      this.toc.extension(),
    ]);
    this.addCommand({
      id: "toggle-toc",
      name: "切换文档目录",
      checkCallback: checking => {
        const view = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (!view?.file || !this.settings.showToc) return false;
        if (!checking) this.toc?.toggleActive();
        return true;
      },
    });
    this.registerMarkdownPostProcessor(splitReadingParagraphs);
    this.registerMarkdownPostProcessor(readingAnnotations(this.app, annotations));
    this.addSettingTab(new FeishuSettingTab(this));
    this.app.workspace.onLayoutReady(() => this.rerenderReadingViews());
  }

  async updateSettings(changes: Partial<FeishuSettings>): Promise<void> {
    this.settings = { ...this.settings, ...changes };
    this.applyStyles();
    this.toc?.syncSettings();
    await this.saveData(this.settings);
  }

  async saveTocOpen(tocOpen: boolean): Promise<void> {
    if (this.settings.tocOpen === tocOpen) return;
    this.settings = { ...this.settings, tocOpen };
    await this.saveData(this.settings);
  }

  onunload(): void {
    this.toc?.destroy();
    this.toc = null;
    for (const document of this.documents) this.clearStyles(document.body);
    this.documents.clear();
    queueMicrotask(() => this.rerenderReadingViews());
  }

  private applyStyles(): void {
    for (const { body } of this.documents) {
      body.classList.add("feishu-lite-blocks");
      body.classList.toggle("feishu-hide-plus", !this.settings.showPlus);
      body.style.setProperty("--feishu-paragraph-spacing", `${this.settings.paragraphSpacing}px`);
      body.style.setProperty("--feishu-line-height", String(this.settings.lineHeight));
      body.style.setProperty("--feishu-image-alignment", this.settings.imageAlignment);
    }
  }

  private clearStyles(body: HTMLElement): void {
    body.classList.remove("feishu-lite-blocks", "feishu-hide-plus");
    body.style.removeProperty("--feishu-paragraph-spacing");
    body.style.removeProperty("--feishu-line-height");
    body.style.removeProperty("--feishu-image-alignment");
  }

  private rerenderReadingViews(): void {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      if (leaf.view instanceof MarkdownView && leaf.view.getMode() === "preview") {
        leaf.view.previewMode.rerender(true);
      }
    }
  }
}
