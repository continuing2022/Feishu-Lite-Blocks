import { EditorSelection, type EditorState, type TransactionSpec } from "@codemirror/state";
import { anchors } from "../annotations/annotation";

export type Mark = "bold" | "italic" | "underline" | "strike" | "code";
export type ColorKey = "color" | "background";
type Style = Partial<Record<Mark, true> & Record<ColorKey, string>>;
interface Run {
  text: string;
  style: Style;
  selected: boolean;
}
interface Fragment {
  from: number;
  to: number;
  runs: Run[];
}

const markdown: Record<string, Style> = {
  "**": { bold: true }, "*": { italic: true }, "***": { bold: true, italic: true },
  "~~": { strike: true }, "`": { code: true },
};
const html: Record<string, Mark> = {
  strong: "bold", em: "italic", u: "underline", s: "strike", code: "code",
};

// Recognize only wrappers we emit. Keep escaped characters, URLs and other tags opaque.
const tokens = new RegExp([
  /\\.|!?\[\[.*?\]\]|!\[.*?\]\([^)]*\)|\[(?=[^\]]*\]\()|\]\((?:[^()]|\([^()]*\))*\)/.source,
  /<span style="(?:color: (?<ink>#[\da-f]{6}))?(?:; )?(?:background-color: (?<fill>#[\da-f]{6}(?:[\da-f]{2})?))?">(?<span>.+?)<\/span>/.source,
  /<(?<tag>strong|em|u|s|code)>(?<html>.+?)<\/\k<tag>>|<[^>]+>/.source,
  /(?<ticks>`+)(?<code>.+?)\k<ticks>/.source,
  /(?<marker>\*{1,3}|~~)(?!\s)(?<emphasis>.+?)(?<![\s\\])\k<marker>(?!\*)/.source,
].join("|"), "gi");

function bodyRange(text: string) {
  const prefix = text.match(/^(?:\s*>[ \t]?)*[ \t]*(?:#{1,6}[ \t]+|(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?/)![0];
  const body = text.slice(prefix.length).replace(/(?:[ \t]+|(?<!\\)\\| \^[\w-]+)$/, "");
  return { offset: prefix.length, body };
}

export function linkTarget(state: EditorState) {
  const range = state.selection.main;
  const line = state.doc.lineAt(range.from);
  if (range.empty || range.to > line.to) return null;
  const { body, offset } = bodyRange(line.text);
  const base = line.from + offset;
  let from = Math.max(range.from, base), to = Math.min(range.to, base + body.length);
  if (from >= to) return null;
  // A link and an annotation would both need to handle clicks on this text.
  if (line.text.includes("data-feishu-id=") &&
      anchors(line.text, line.from).some(n => n.from < to && n.to > from)) return null;
  for (const match of line.text.matchAll(/!?\[([^\[\]]+)\]\(((?:[^()]|\([^()]*\))*)\)/g)) {
    const start = line.from + match.index!, end = start + match[0].length;
    if (start >= to || end <= from) continue;
    if (from < start || to > end || match[0].startsWith("!")) return null;
    return { from: start, to: end, label: match[1], url: match[2] };
  }
  // Markdown links must sit outside inline HTML widgets in Live Preview.
  const before = line.text.slice(0, from - line.from);
  const after = line.text.slice(to - line.from);
  const opening = before.match(/(?:<(?:span style="[^"]+"|strong|em|u|s|code)>)+$/i)?.[0];
  if (opening) {
    const close = [...opening.matchAll(/<(\w+)/g)].reverse().map(m => "</" + m[1] + ">").join("");
    if (!after.startsWith(close)) return null;
    from -= opening.length;
    to += close.length;
  }
  if (/<(?:span|u|code)\b[^>]*>[^<]*$/i.test(line.text.slice(0, from - line.from))) return null;
  const label = state.sliceDoc(from, to);
  if (/[\[\]]/.test(label) || /\[\[[^\]]*$/.test(line.text.slice(0, from - line.from))) return null;
  return { from, to, label, url: null };
}

function fragments(state: EditorState): Fragment[] {
  const range = state.selection.main;
  const result: Fragment[] = [];
  if (range.empty || state.readOnly || state.selection.ranges.length !== 1) return result;
  for (let pos = range.from; pos < range.to;) {
    const line = state.doc.lineAt(pos);
    pos = line.to + 1;
    const { offset, body } = bodyRange(line.text);
    const base = line.from + offset;
    const from = Math.max(range.from, base), to = Math.min(range.to, base + body.length);
    if (from >= to) continue;

    const part: Fragment = { from, to, runs: [] };
    function plain(text: string, start: number, style: Style, opaque = false) {
      const end = start + text.length;
      const a = Math.max(start, from), b = Math.min(end, to);
      if (opaque || a >= b) {
        if (text) part.runs.push({ text, style, selected: false });
        return;
      }
      if (a > start) part.runs.push({ text: text.slice(0, a - start), style, selected: false });
      part.runs.push({ text: text.slice(a - start, b - start), style, selected: true });
      if (b < end) part.runs.push({ text: text.slice(b - start), style, selected: false });
    }
    // Include the complete outer wrapper when editing only part of formatted text.
    function parse(source: string, offset: number, style: Style, depth: number) {
      let cursor = 0;
      for (const m of source.matchAll(tokens)) {
        const at = m.index!, start = offset + at, end = start + m[0].length;
        if (!depth && end <= from) continue;
        if (!depth && start >= to) break;
        if (!depth) {
          part.from = Math.min(part.from, start);
          part.to = Math.max(part.to, end);
          cursor = Math.max(cursor, part.from - offset);
        }
        plain(source.slice(cursor, at), offset + cursor, style);
        cursor = at + m[0].length;
        const groups = m.groups!;
        const inner = groups.span ?? groups.html ?? groups.code ?? groups.emphasis;
        if (!inner || depth >= 8 || (groups.ticks && groups.ticks.length > 1)) {
          plain(m[0], start, style, true);
          continue;
        }
        const next = { ...style };
        if (groups.ink) next.color = groups.ink;
        if (groups.fill) next.background = groups.fill;
        if (groups.tag) next[html[groups.tag.toLowerCase()]] = true;
        const marker = groups.ticks ?? groups.marker;
        if (marker) Object.assign(next, markdown[marker]);
        const innerStart = start + (marker ? marker.length : m[0].indexOf(">") + 1);
        if (next.code) plain(inner, innerStart, next, /<[^>]*>/.test(inner));
        else parse(inner, innerStart, next, depth + 1);
      }
      const rest = depth ? cursor : Math.max(cursor, part.from - offset);
      plain(source.slice(rest, depth ? undefined : part.to - offset), offset + rest, style);
    }
    parse(body, base, {}, 0);
    // Leave spaces outside delimiters at every boundary, including links and embeds.
    part.runs = part.runs.flatMap((run, i, runs) => {
      if (!run.selected) return [run];
      const trim = runs[i - 1]?.selected ? run.text : run.text.trimStart();
      const text = runs[i + 1]?.selected ? trim : trim.trimEnd();
      if (text === run.text) return [run];
      const left = run.text.length - trim.length;
      return [
        { ...run, selected: false, text: run.text.slice(0, left) },
        { ...run, text },
        { ...run, selected: false, text: trim.slice(text.length) },
      ].filter(piece => piece.text);
    });
    if (part.runs.some(r => r.selected)) result.push(part);
  }
  return result;
}

function wrappers(style: Style, mixedEmphasis: boolean): string[][] {
  const result: string[][] = [];
  const css = [];
  if (style.color) css.push("color: " + style.color);
  if (style.background) css.push("background-color: " + style.background);
  if (css.length) result.push(['<span style="' + css.join("; ") + '">', "</span>"]);
  if (style.underline) result.push(["<u>", "</u>"]);
  const useHtml = result.length > 0 || mixedEmphasis;
  for (const [mark, tag, marker] of [
    ["bold", "strong", "**"], ["italic", "em", "*"], ["strike", "s", "~~"], ["code", "code", "`"],
  ] as const) {
    if (style[mark]) result.push(useHtml ? ["<" + tag + ">", "</" + tag + ">"] : [marker, marker]);
  }
  return result;
}

function commonStyle(parts: Fragment[]): Style {
  const runs = parts.flatMap(p => p.runs.filter(r => r.selected && r.text.trim()));
  const common = { ...runs[0]?.style };
  for (const key of Object.keys(common) as (keyof Style)[]) {
    if (runs.some(r => r.style[key] !== common[key])) delete common[key];
  }
  return common;
}

export function selectionStyle(state: EditorState): Style {
  return commonStyle(fragments(state));
}

export function inlineTransaction(state: EditorState, action: Mark | ColorKey | "clear", color?: string): TransactionSpec | null {
  const parts = fragments(state);
  const current = commonStyle(parts);
  const changes = [];
  let first = -1, last = -1, delta = 0;
  for (const part of parts) {
    let insert = "";
    let stack: string[][] = [];
    function transition(next: string[][]) {
      let i = 0;
      while (i < stack.length && stack[i][0] === next[i]?.[0]) i++;
      for (let j = stack.length - 1; j >= i; j--) insert += stack[j][1];
      for (let j = i; j < next.length; j++) insert += next[j][0];
      stack = next;
    }
    for (const run of part.runs) {
      let style = { ...run.style };
      if (run.selected) {
        if (action === "clear") style = {};
        else if (action === "color" || action === "background") {
          if (color) style[action] = color;
          else delete style[action];
        } else if (current[action]) delete style[action];
        else style[action] = true;
      }
      run.style = style;
    }
    // Adjacent Markdown emphasis delimiters can merge into ambiguous runs of stars.
    const emphasis = part.runs.filter(r => r.style.bold || r.style.italic);
    const mixed = emphasis.some(r => r.style.bold !== emphasis[0].style.bold ||
      r.style.italic !== emphasis[0].style.italic);
    // Markdown delimiters are literal inside Obsidian's inline HTML widgets.
    const line = state.doc.lineAt(part.from);
    const annotated = line.text.includes("data-feishu-id=") &&
      anchors(line.text, line.from).some(n => n.from < part.to && n.to > part.from);
    for (const run of part.runs) {
      transition(wrappers(run.style, mixed || annotated));
      if (run.selected && first < 0) first = part.from + delta + insert.length;
      insert += run.text;
      if (run.selected) last = part.from + delta + insert.length;
    }
    transition([]);
    if (insert === state.sliceDoc(part.from, part.to)) continue;
    changes.push({ from: part.from, to: part.to, insert });
    delta += insert.length - (part.to - part.from);
  }
  if (!changes.length) return null;
  const backward = state.selection.main.anchor > state.selection.main.head;
  return { changes, selection: backward ? EditorSelection.single(last, first) : EditorSelection.single(first, last),
    userEvent: "input.format.inline" };
}
