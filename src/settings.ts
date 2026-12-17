import { PluginSettingTab, Setting } from "obsidian";
import type FeishuLiteBlocks from "./main";

export interface FeishuSettings {
  paragraphSpacing: 8 | 12 | 16;
  lineHeight: 1.6 | 1.7 | 1.8;
  imageAlignment: keyof typeof imageAlignments;
  showPlus: boolean;
  slashMenu: boolean;
  showToc: boolean;
  tocOpen: boolean;
}

const imageAlignments = { left: "左对齐", center: "居中", right: "右对齐" };

const defaults: FeishuSettings = {
  paragraphSpacing: 8,
  lineHeight: 1.6,
  imageAlignment: "center",
  showPlus: true,
  slashMenu: true,
  showToc: true,
  tocOpen: true,
};

export function readSettings(data: Partial<FeishuSettings> | null): FeishuSettings {
  const spacing = data?.paragraphSpacing;
  const height = data?.lineHeight;
  const alignment = data?.imageAlignment;
  return {
    paragraphSpacing: spacing === 12 || spacing === 16 ? spacing : defaults.paragraphSpacing,
    lineHeight: height === 1.7 || height === 1.8 ? height : defaults.lineHeight,
    imageAlignment: alignment === "left" || alignment === "right" ? alignment : defaults.imageAlignment,
    showPlus: typeof data?.showPlus === "boolean" ? data.showPlus : defaults.showPlus,
    slashMenu: typeof data?.slashMenu === "boolean" ? data.slashMenu : defaults.slashMenu,
    showToc: typeof data?.showToc === "boolean" ? data.showToc : defaults.showToc,
    tocOpen: typeof data?.tocOpen === "boolean" ? data.tocOpen : defaults.tocOpen,
  };
}

export class FeishuSettingTab extends PluginSettingTab {
  constructor(private readonly plugin: FeishuLiteBlocks) {
    super(plugin.app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("段落间距")
      .addDropdown(dropdown => dropdown
        .addOptions({ "8": "紧凑（8 px）", "12": "适中（12 px）", "16": "宽松（16 px）" })
        .setValue(String(this.plugin.settings.paragraphSpacing))
        .onChange(value => this.plugin.updateSettings({ paragraphSpacing: Number(value) as FeishuSettings["paragraphSpacing"] })));

    new Setting(containerEl)
      .setName("正文行高")
      .addDropdown(dropdown => dropdown
        .addOptions({ "1.6": "1.6", "1.7": "1.7", "1.8": "1.8" })
        .setValue(String(this.plugin.settings.lineHeight))
        .onChange(value => this.plugin.updateSettings({ lineHeight: Number(value) as FeishuSettings["lineHeight"] })));

    new Setting(containerEl)
      .setName("图片对齐")
      .setDesc("适用于实时预览和阅读视图中单独成行的图片。")
      .addDropdown(dropdown => dropdown
        .addOptions(imageAlignments)
        .setValue(this.plugin.settings.imageAlignment)
        .onChange(value => this.plugin.updateSettings({ imageAlignment: value as FeishuSettings["imageAlignment"] })));

    new Setting(containerEl)
      .setName("显示行首 + 悬浮按钮")
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.showPlus)
        .onChange(showPlus => this.plugin.updateSettings({ showPlus })));

    new Setting(containerEl)
      .setName("空行输入 / 呼出工具栏")
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.slashMenu)
        .onChange(slashMenu => this.plugin.updateSettings({ slashMenu })));

    new Setting(containerEl)
      .setName("显示文档目录")
      .setDesc("在笔记左侧显示飞书风格目录，窗口变窄时自动收起并支持以弹窗展开。")
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.showToc)
        .onChange(showToc => this.plugin.updateSettings({ showToc })));
  }
}
