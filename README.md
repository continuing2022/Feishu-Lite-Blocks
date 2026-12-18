# Feishu Lite Blocks

Feishu Lite Blocks brings Feishu-inspired paragraph spacing and a quick-insert toolbar to Obsidian Desktop. It supports Live Preview and Reading view. The plugin interface is in Simplified Chinese.

## Usage

- In Live Preview, press **Enter** for a new paragraph or **Shift+Enter** for a compact line break within the paragraph.
- Use the Feishu-style document outline on the left to jump between headings, collapse or expand it manually, hover the collapsed button to preview the outline, or click to open it as a floating popover when the window is narrow.
- Select text in Live Preview to toggle bold, italic, underline, strikethrough or inline code, set text and background colors independently, or clear formatting. Select a single line to add or edit a link.
- Use the first dropdown on the selection toolbar to convert one or more lines to paragraphs, H1–H6 headings, lists, tasks or quotes. Blank lines are preserved.
- Search the insert menu by name or alias. Try `/h2`, `/todo`, `/table` or `/python`. Use arrow keys to navigate and Enter to confirm.
- Hover over a line and click the **+** button, or type `/` on an empty line, to open the insert toolbar. Use it to insert headings, lists, tasks, code blocks, callouts, links, tables, and attachments.
- In the plugin settings, adjust paragraph spacing, line height, and the alignment of standalone images, or turn off either toolbar shortcut. Images are centered by default.

### Attachment access

When you choose **图片** (Images) or **视频或文件** (Video or files), the plugin opens the system file picker. It reads the files you select, including files outside your vault, copies them into your vault’s configured attachment location, and inserts links or embeds in the current note. Attachment import runs locally.

## 使用方法

- 在实时预览中，按 **Enter** 分段，按 **Shift+Enter** 在段内紧凑换行。阅读视图也会应用段落排版。
- 在笔记左侧使用飞书风格文档目录快速跳转标题，支持手动展开或收起；收起状态下悬停左上角目录按钮可弹出目录预览（移开自动关闭），窗口变窄时目录自动收起并支持点击以弹窗形式固定打开。
- 在实时预览中选中文字，使用浮动工具栏设置加粗、斜体、下划线、删除线和行内代码。橡皮擦可清除这些样式及颜色。选中单行文字可添加链接，选中链接文字可修改地址或取消链接。
- 文字颜色和背景颜色可分别设置、重置。按住 Shift 点击对应的颜色按钮可复用本次会话中上一次选择的颜色。下划线及自定义颜色使用行内 HTML 保存。
- 选中一行或多行，点击工具栏左侧的格式菜单，在正文、H1～H6 标题、有序列表、无序列表、任务列表和引用之间转换。操作按整行生效，保留空行。
- 将鼠标悬停在正文行上并点击左侧 **+**，或在空行输入 `/`，即可插入标题、列表、任务、代码块、标注、链接、表格和附件。
- 在插入菜单中继续输入中文、英文或拼音首字母搜索。例如 `/h2`、`/任务`、`/todo`、`/bg`（表格）、`/gs`（公式）和 `/python`。用方向键选择、Enter 确认。Esc 关闭菜单并保留斜杠，搜索框为空时按退格会一并删除斜杠。
- 在插件设置中可以调整段落间距、正文行高和独立图片的对齐方式，也可以分别关闭两个工具栏入口。图片默认居中，可改为左对齐或右对齐。
- 选择「图片」或「视频或文件」后，插件只读取你在系统文件选择器中选中的文件（包括库外文件），将副本保存到库设定的附件目录，并在当前笔记插入链接或嵌入。导入在本地完成。

## Development

```sh
npm ci
npm test
npm run build
```

For manual testing, copy `main.js`, `manifest.json`, and `styles.css` to `.obsidian/plugins/feishu-lite-blocks/` in a test vault. Reload Obsidian and enable Feishu Lite Blocks under **Settings → Community plugins**.

## License

[MIT](LICENSE).
