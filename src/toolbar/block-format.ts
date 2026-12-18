import { EditorSelection, type EditorState, type TransactionSpec } from "@codemirror/state";

export const prefixes = {
  paragraph: "", h1: "# ", h2: "## ", h3: "### ", h4: "#### ", h5: "##### ", h6: "###### ",
  ordered: "1. ", bullet: "- ", task: "- [ ] ", quote: "> ",
};
export type BlockFormat = keyof typeof prefixes;

const marker = /^(#{1,6}(?=[ \t]|$)|[-+*]|\d{1,9}[.)]|>)(?:[ \t]+|$)(?:\[([ xX])\](?:[ \t]+|$))?/;

export function blockType(text: string): BlockFormat {
  const match = text.trimStart().match(marker);
  if (!match) return text.trimStart().startsWith(">") ? "quote" : "paragraph";
  const token = match[1];
  if (token.startsWith("#")) return ("h" + token.length) as BlockFormat;
  if (token === ">") return "quote";
  if (match[2]) return "task";
  return token.length > 1 ? "ordered" : "bullet";
}

export function convertLine(text: string, action: BlockFormat, ordinal = 1): string {
  let content = text.trimStart();
  let indent = text.slice(0, text.length - content.length);
  let prefix = action === "ordered" ? ordinal + ". " : prefixes[action];
  const type = blockType(text);
  const match = content.match(marker);
  if (type === "quote") content = content.replace(/^>[ \t]?/, "");
  else if (match) {
    const list = !type.startsWith("h");
    content = content.slice(list ? match[0].length : content.match(/^#+[ \t]*/)![0].length);
    if (!list) content = content.replace(/(?:^|[ \t]+)#+[ \t]*$/, "");
    if (action === "task" && list && match[2]) prefix = "- [" + match[2] + "] ";
  }
  if (action.startsWith("h") && !/^ {0,3}$/.test(indent)) indent = "";
  return indent + prefix + content;
}

export function blockTransaction(state: EditorState, action: BlockFormat): TransactionSpec | null {
  const range = state.selection.main;
  if (range.empty || state.readOnly || state.selection.ranges.length !== 1) return null;
  const changes = [];
  const counts = new Map<number, number>();
  let first = -1, last = -1, delta = 0;
  for (let pos = range.from; pos < range.to;) {
    const line = state.doc.lineAt(pos);
    pos = line.to + 1;
    if (!line.text.trim()) {
      counts.clear();
      continue;
    }
    const depth = line.text.search(/\S/);
    for (const key of counts.keys()) if (key > depth) counts.delete(key);
    const ordinal = (counts.get(depth) ?? 0) + 1;
    counts.set(depth, ordinal);
    const insert = convertLine(line.text, action, ordinal);
    if (first < 0) first = line.from;
    delta += insert.length - line.length;
    last = line.to + delta;
    if (insert !== line.text) changes.push({ from: line.from, to: line.to, insert });
  }
  if (!changes.length) return null;
  return { changes, selection: range.anchor > range.head ? EditorSelection.single(last, first)
    : EditorSelection.single(first, last), userEvent: "input.format.block" };
}
