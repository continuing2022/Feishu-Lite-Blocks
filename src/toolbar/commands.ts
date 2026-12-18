import type { ToolbarAction } from "./actions";
import type { BlockFormat } from "./block-format";

export interface Item {
  action: ToolbarAction;
  label: string;
  icon: string;
  aliases: string;
}

const headings = [..."一二三四五六"].map((n, i) => ({
  action: ("h" + (i + 1)) as BlockFormat, label: n + "级标题", icon: "H" + (i + 1),
  aliases: "标题 bt heading title " + (i + 1) + "级标题",
}));

export const blockItems = [
  { action: "paragraph", label: "正文", icon: "type", aliases: "文本 text zw paragraph" },
  ...headings,
  { action: "ordered", label: "有序列表", icon: "list-ordered", aliases: "yx yxlb ordered list number" },
  { action: "bullet", label: "无序列表", icon: "list", aliases: "wx wxlb bullet list unordered" },
  { action: "task", label: "任务列表", icon: "square-check", aliases: "待办 todo task rw db checklist" },
  { action: "quote", label: "引用", icon: "quote", aliases: "yy quote" },
] satisfies (Item & { action: BlockFormat })[];

export const basic: Item[] = [
  ...blockItems.slice(1),
  { action: "code", label: "代码块", icon: "code", aliases: "code dm dmk" },
  { action: "callout", label: "高亮块", icon: "lightbulb", aliases: "callout highlight gl glk" },
];

export const common: Item[] = [
  blockItems[0],
  { action: "divider", label: "分割线", icon: "minus", aliases: "fgx hr divider" },
  { action: "link", label: "超链接", icon: "link", aliases: "lj clj link url" },
  { action: "math", label: "数学公式", icon: "sigma", aliases: "gs math latex" },
  { action: "images", label: "图片", icon: "image", aliases: "tp image photo" },
  { action: "files", label: "视频或文件", icon: "paperclip", aliases: "sp wj file video" },
  { action: "table", label: "表格", icon: "table-2", aliases: "bg table" },
];

const searchable: Item[] = [
  ...basic, ...common,
  { action: "python", label: "Python 代码块", icon: "code", aliases: "py python" },
];

export function searchCommands(query: string, recent: ToolbarAction[] = []): Item[] {
  const key = query.toLowerCase().trim().replace(/^\//, "");
  function score(item: Item) {
    const words = [item.label.toLowerCase(), item.action, ...item.aliases.split(" ")];
    if (words.includes(key)) return 0;
    if (words.some(w => w.startsWith(key))) return 1;
    if (words.some(w => w.includes(key))) return 2;
    return words.some(w => {
      let i = 0;
      for (const c of w) if (c === key[i]) i++;
      return i === key.length;
    }) ? 3 : 4;
  }
  const rank = (action: ToolbarAction) => {
    const index = recent.indexOf(action);
    return index < 0 ? recent.length : index;
  };
  return searchable.map(item => ({ item, score: score(item) }))
    .filter(entry => entry.score < 4)
    .sort((a, b) => a.score - b.score || rank(a.item.action) - rank(b.item.action))
    .map(entry => entry.item);
}
