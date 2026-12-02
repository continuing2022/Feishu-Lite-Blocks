import { EditorSelection, type EditorState, type TransactionSpec } from "@codemirror/state";

const colorSpan = /<span style="color: (#[\da-f]{6})">((?:(?!<\/?span\b).)*?)<\/span>/gi;

function wrap(text: string, color: string | null): string {
  return color && text ? `<span style="color: ${color}">${text}</span>` : text;
}

// Close and reopen inline formatting when a color change splits a styled run.
function styledSlice(source: string, from: number, to: number): string {
  if (from >= to) return "";
  const active: string[] = [];
  function scan(fragment: string) {
    for (const match of fragment.matchAll(/<(\/?)(strong|s)>/g)) {
      if (match[1]) active.pop();
      else active.push(match[2]);
    }
  }
  scan(source.slice(0, from));
  const opening = active.map(tag => `<${tag}>`).join("");
  const fragment = source.slice(from, to);
  scan(fragment);
  return opening + fragment + active.reverse().map(tag => `</${tag}>`).join("");
}

// Work one line at a time so paragraph boundaries and Markdown block prefixes survive.
export function colorTransaction(state: EditorState, color: string | null): TransactionSpec | null {
  const range = state.selection.main;
  if (range.empty || state.readOnly || state.selection.ranges.length !== 1) return null;
  const changes = [];
  let first = -1, last = -1, delta = 0;
  for (let pos = range.from; pos < range.to;) {
    const line = state.doc.lineAt(pos);
    const prefix = line.text.match(/^(?:\s*>[ \t]?)*[ \t]*(?:(?:#{1,6}|[-+*]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?/)![0];
    const from = Math.max(pos - line.from, prefix.length);
    const to = Math.min(range.to, line.to) - line.from;
    pos = line.to + 1;
    if (from >= to) continue;

    let start = from, end = to, before = "", after = "", content = "", cursor = from;
    for (const match of line.text.matchAll(colorSpan)) {
      const a = match.index!, b = a + match[0].length;
      if (b <= from || a >= to) continue;
      const inner = a + match[0].indexOf(">") + 1;
      let left = Math.max(0, Math.min(match[2].length, from - inner));
      let right = Math.max(0, Math.min(match[2].length, to - inner));
      const head = match[2].slice(0, left);
      const tail = match[2].slice(right);
      if (/^(?:<strong>|<s>)*$/.test(head) && /^(?:<\/strong>|<\/s>)*$/.test(tail)) {
        left = 0;
        right = match[2].length;
      }
      if (a > cursor) content += line.text.slice(cursor, a);
      content += styledSlice(match[2], left, right);
      if (a < from) before = wrap(styledSlice(match[2], 0, left), match[1]);
      if (b > to) after = wrap(styledSlice(match[2], right, match[2].length), match[1]);
      start = Math.min(start, a);
      end = Math.max(end, b);
      cursor = b;
    }
    if (cursor < to) content += line.text.slice(cursor, to);
    if (!content) continue;
    // Preserve visible emphasis when Live Preview replaces the colored span with an HTML widget.
    if (color) {
      for (;;) {
        const marker = line.text.slice(0, start).match(/(\*\*|~~)$/)?.[1];
        if (!marker || !line.text.startsWith(marker, end)) break;
        const tag = marker === "**" ? "strong" : "s";
        content = `<${tag}>${content}</${tag}>`;
        start -= marker.length;
        end += marker.length;
      }
    }
    const styled = wrap(content, color);
    const insert = before + styled + after;
    const contentStart = line.from + start + delta + before.length + (color ? styled.indexOf(">") + 1 : 0);
    if (first < 0) first = contentStart + content.match(/^(?:<strong>|<s>)*/)![0].length;
    last = contentStart + content.length - content.match(/(?:<\/strong>|<\/s>)*$/)![0].length;
    if (insert !== line.text.slice(start, end)) {
      changes.push({ from: line.from + start, to: line.from + end, insert });
      delta += insert.length - (end - start);
    }
  }
  if (!changes.length) return null;
  const backward = range.anchor > range.head;
  return { changes, selection: EditorSelection.single(backward ? last : first, backward ? first : last),
    userEvent: "input.format.color" };
}
