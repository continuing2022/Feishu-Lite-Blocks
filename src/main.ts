import { MarkdownView, Plugin } from "obsidian";
import { softBreakExtension } from "./line-break/soft-break-cm6";
import { splitReadingParagraphs } from "./line-break/reading-paragraph";
import { FeishuSettingTab, readSettings, type FeishuSettings } from "./settings";
import { toolbarExtension } from "./toolbar/gutter-plus-cm6";
import { selectionToolbarExtension } from "./toolbar/selection-toolbar";

export default class FeishuLiteBlocks extends Plugin {
  settings: FeishuSettings = readSettings(null);
  private readonly documents = new Set<Document>();

  async onload(): Promise<void> {
    this.settings = readSettings(await this.loadData());
    this.documents.add(document);
    this.app.workspace.iterateAllLeaves(leaf => this.documents.add(leaf.view.containerEl.ownerDocument));
    this.applyStyles();

    this.registerEvent(this.app.workspace.on("window-open", (_workspaceWindow, window) => {
      this.documents.add(window.document);
      this.applyStyles();
    }));
    this.registerEvent(this.app.workspace.on("window-close", (_workspaceWindow, window) => {
      this.clearStyles(window.document.body);
      this.documents.delete(window.document);
    }));

    this.registerEditorExtension([
      softBreakExtension,
      toolbarExtension(this.app, () => this.settings),
      selectionToolbarExtension(this.app),
    ]);
    this.registerMarkdownPostProcessor(splitReadingParagraphs);
    this.addSettingTab(new FeishuSettingTab(this));
    this.app.workspace.onLayoutReady(() => this.rerenderReadingViews());
  }

  async updateSettings(changes: Partial<FeishuSettings>): Promise<void> {
    this.settings = { ...this.settings, ...changes };
    this.applyStyles();
    await this.saveData(this.settings);
  }

  onunload(): void {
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
