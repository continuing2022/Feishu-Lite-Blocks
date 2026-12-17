export interface TocHeading {
  text: string;
  level: number;
  depth: number;
  line: number;
}

export interface TocDocument {
  title: string | null;
  titleLine: number;
  headings: TocHeading[];
}

const htmlEntities: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};

export function cleanHeadingText(raw: string): string {
  let text = raw
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/%%[\s\S]*?%%/g, "")
    .replace(/(?:^|[ \t]+)#+[ \t]*$/, "")
    .replace(/<\/?[a-zA-Z][\w:-]*(?:\s[^>]*)?>/g, "")
    .replace(/&(?:nbsp|amp|lt|gt|quot|#39);/gi, match => htmlEntities[match.toLowerCase()] ?? match)
    .replace(/!\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g, (_m, file: string, alias?: string) => alias ?? file)
    .replace(/\[\[([^\]|#]*)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g, (_m, file: string, sub?: string, alias?: string) =>
      alias || (file && sub ? `${file} > ${sub}` : file || sub || ""))
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1");

  for (let pass = 0; pass < 2; pass++) {
    const next = text
      .replace(/(\*\*|__|~~|==)(?=\S)(.+?)(?<=\S)\1/g, "$2")
      .replace(/\*(\S(?:.*?\S)?)\*/g, "$1")
      .replace(/(^|[\s([{'"“‘])_(\S(?:.*?\S)?)_(?=$|[\s)\]}'"”’，。、；：！？,.!?;:])/g, "$1$2");
    if (next === text) break;
    text = next;
  }

  return text
    .replace(/\\([\\`*_{}[\]()#+\-.!|~>])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseToc(source: string, noteTitle: string | null): TocDocument {
  const lines = source.split(/\r?\n/);
  let start = 0;
  if (lines[0] && /^---[ \t]*$/.test(lines[0])) {
    for (let i = 1; i < lines.length; i++) {
      if (/^(?:---|\.\.\.)[ \t]*$/.test(lines[i])) {
        start = i + 1;
        break;
      }
    }
  }

  let firstContentLine = start;
  while (firstContentLine < lines.length && !lines[firstContentLine].trim()) {
    firstContentLine++;
  }

  const parsed: { text: string; level: number; line: number }[] = [];
  let fence: { char: string; length: number } | null = null;
  let inHtmlComment = false;
  let inPercentComment = false;

  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      const close = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
      if (close && close[1][0] === fence.char && close[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }
    if (inHtmlComment) {
      if (line.includes("-->")) inHtmlComment = false;
      continue;
    }
    if (inPercentComment) {
      if (line.includes("%%")) inPercentComment = false;
      continue;
    }

    const openFence = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (openFence && (openFence[1][0] === "~" || !openFence[2].includes("`"))) {
      fence = { char: openFence[1][0], length: openFence[1].length };
      continue;
    }
    if (/^[ \t]*<!--/.test(line)) {
      if (!line.includes("-->") || line.lastIndexOf("<!--") > line.lastIndexOf("-->")) {
        inHtmlComment = true;
      }
      continue;
    }
    if (/^[ \t]*%%/.test(line)) {
      const stripped = line.replace(/`[^`]*`/g, "").replace(/%%[\s\S]*?%%/g, "");
      if (stripped.includes("%%")) inPercentComment = true;
      continue;
    }

    const match = line.match(/^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/);
    if (!match) continue;
    const text = cleanHeadingText(match[2] ?? "");
    if (text) parsed.push({ text, level: match[1].length, line: i });
  }

  const title = noteTitle?.trim() || null;
  let titleLine = 0;
  if (title && parsed.length > 0 && parsed[0].line === firstContentLine && parsed[0].text === title) {
    titleLine = parsed[0].line;
    parsed.shift();
  }

  const stack: number[] = [];
  const headings: TocHeading[] = parsed.map(item => {
    while (stack.length && stack[stack.length - 1] >= item.level) stack.pop();
    const depth = Math.min(stack.length, 5);
    stack.push(item.level);
    return { text: item.text, level: item.level, depth, line: item.line };
  });

  return { title, titleLine, headings };
}

export function sameTocShape(a: TocDocument | null, b: TocDocument): boolean {
  if (!a || a.title !== b.title || a.headings.length !== b.headings.length) return false;
  for (let i = 0; i < b.headings.length; i++) {
    if (a.headings[i].text !== b.headings[i].text || a.headings[i].depth !== b.headings[i].depth) {
      return false;
    }
  }
  return true;
}
