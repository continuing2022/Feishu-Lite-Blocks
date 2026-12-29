export const statuses = { question: "待理解", note: "补充说明", understood: "已理解" };
export type Status = keyof typeof statuses;
export interface Annotation {
  id: string;
  state: Status;
  text: string;
}

interface TextRange {
  from: number;
  to: number;
  body: string;
  source: string;
}

export type Anchor = Annotation & TextRange;

export interface Target extends TextRange {
  existing?: Anchor;
}

// One line of readable HTML. Keep Markdown comments, wikilinks and literal
// entities in the note from being interpreted as part of the host document.
const entities: Record<string, string> = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "\n": "&#10;", "\r": "&#13;",
  "%": "&#37;", "[": "&#91;", "]": "&#93;", "\\": "&#92;", "`": "&#96;", "|": "&#124;",
};
const decoded = Object.fromEntries(Object.entries(entities).map(([char, entity]) => [entity, char]));

export function wrap(body: string, note: Annotation): string {
  const text = note.text.replace(/[&<>"\r\n%\[\]\\`|]/g, c => entities[c]);
  return `<span data-feishu-id="${note.id}" data-feishu-state="${note.state}" data-feishu-note="${text}">${body}</span>`;
}

export function anchors(source: string, offset = 0): Anchor[] {
  const result: Anchor[] = [];
  const start = /<span data-feishu-id="([a-f0-9-]+)" data-feishu-state="(question|note|understood)" data-feishu-note="([^"<>\r\n]*)">/g;
  for (const match of source.matchAll(start)) {
    const from = match.index!;
    const inner = from + match[0].length;
    // A color applied later may introduce a nested span.
    const tags = /<span(?:\s[^>\n]*)?>|<\/span>|\n/g;
    tags.lastIndex = inner;
    let depth = 1, tag;
    while ((tag = tags.exec(source)) && tag[0] !== "\n") {
      if (tag[0].startsWith("<span data-feishu-id=")) break;
      depth += tag[0] === "</span>" ? -1 : 1;
      if (depth) continue;
      const text = match[3].replace(/&(?:amp|lt|gt|quot|#\d+);/g, entity => decoded[entity] ?? entity);
      result.push({ id: match[1], state: match[2] as Status, text, from: offset + from,
        to: offset + tags.lastIndex, body: source.slice(inner, tag.index), source: source.slice(from, tags.lastIndex) });
      break;
    }
  }
  return result;
}

export function targetFor(line: string, offset: number, start: number, end: number): Target | null {
  if (start < offset || start >= end || end > offset + line.length) return null;
  const prefix = line.match(/^(?:\s*>[ \t]?)*[ \t]*(?:#{1,6}[ \t]+|(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?/)![0];
  const from = Math.max(prefix.length, start - offset);
  const to = Math.min(end - offset, line.replace(/(?:\s+\^[\w-]+|(?<!\\)\\|\s+)$/, "").length);
  const raw = line.slice(from, to);
  let body = raw.trim();
  if (!body) return null;
  let a = from + raw.length - raw.trimStart().length;
  // A select-all gesture on a bold or highlighted phrase can include the delimiters.
  const emphasis = body.match(/^(\*{1,3}|~~|==|__)(\S(?:.*\S)?)\1$/);
  if (emphasis) {
    a += emphasis[1].length;
    body = emphasis[2];
  }
  const b = a + body.length;
  const hits = anchors(line, offset).filter(n => n.from < b + offset && n.to > a + offset);
  if (hits.length) {
    const n = hits[0];
    if (hits.length !== 1 || a + offset < n.from || b + offset > n.to) return null;
    return { ...n, existing: n };
  }

  // Keep markup outside the new HTML widget. Markdown in a widget is literal in Live Preview.
  const opaque = /`+[^`]*`+|%%.*?%%|!?\[\[.*?\]\]|!?\[[^\]]*\]\([^)]*\)|<[^>]*>|\$[^$]+\$/g;
  for (const m of line.matchAll(opaque)) {
    if (m.index! < b && m.index! + m[0].length > a) return null;
  }
  if (/[*`]|~~|__|==|\[|\]|%%|\\|<\/?[a-z]/i.test(body) || /\\$/.test(line.slice(0, a))) return null;
  return { from: offset + a, to: offset + b, source: body, body };
}

// Reading view may lag behind a file change. Never guess when a copied
// annotation has the same ID twice, or overwrite a newer edit.
export function findUnique(source: string, id: string, offset = 0): Anchor | null {
  const hits = anchors(source, offset).filter(n => n.id === id);
  return hits.length === 1 ? hits[0] : null;
}

export function replacement(target: Target, note: Annotation | null): string {
  return note ? wrap(target.body, note) : target.body;
}

export function updateSource(source: string, original: Anchor, next: Annotation | null): string | null {
  const current = findUnique(source, original.id);
  if (!current || current.source !== original.source) return null;
  return source.slice(0, current.from) + replacement(current, next) + source.slice(current.to);
}
