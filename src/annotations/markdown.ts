import { Marked } from "marked";

// Pasting a rendered table into older annotation editors left tab-separated
// rows, or a column of labels followed by checkmarks. Only infer a grid when
// several consecutive rows agree, and never change the saved source.
function tableCells(line: string, columns: number): string[] | null {
  const cells = line.split("\t").map(cell => cell.trim());
  if (cells.length === columns) return cells;
  const values = line.trim().split(/\s+/);
  const flags = values.slice(1 - columns);
  if (values.length < columns || !flags.every(value => /^(?:✅|❌|✓|✔|✗|×|—|–|-)$/.test(value))) return null;
  return [values.slice(0, 1 - columns).join(" "), ...flags];
}

function recoverTables(text: string): string {
  if (!/[\t✅❌✓✔✗]/.test(text)) return text;
  const lines = text.split("\n");
  const output: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const header = line.trim().split(line.includes("\t") ? /\t/ : /\s+/);
    if (header.length < 2 || header.length > 12 || header.some(cell => !cell || cell.includes("|"))) {
      output.push(line);
      continue;
    }
    const rows: string[][] = [];
    for (let j = i + 1; j < lines.length; j++) {
      const cells = tableCells(lines[j], header.length);
      if (!cells || !cells[0] || cells.some(cell => cell.includes("|"))) break;
      rows.push(cells);
    }
    if (rows.length < (line.includes("\t") ? 1 : 2)) {
      output.push(line);
      continue;
    }
    output.push("", ...[header, header.map(() => "---"), ...rows].map(cells => "| " + cells.join(" | ") + " |"), "");
    i += rows.length;
  }
  return output.join("\n");
}

function literal(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// An annotation is inert content. Do not run vault post-processors or load
// external embeds on hover. Only the formatting toolbar's HTML is accepted.
const formatting = /^<\/?(?:strong|em|u|s|code)>$|^<\/span>$|^<span style="(?:color: #[\da-f]{6}(?:; )?)?(?:background-color: #[\da-f]{6}(?:[\da-f]{2})?)?">$/i;
const markdown = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html({ text, block }) {
      if (formatting.test(text)) return text;
      return block ? "<p>" + literal(text) + "</p>" : literal(text);
    },
    image({ text }) { return literal(text); },
    link({ href, tokens }) {
      if (/^(?:https?:\/\/|mailto:)/i.test(href)) return false;
      return this.parser.parseInline(tokens);
    },
    br({ raw }) {
      return /\\\n| {2,}\n/.test(raw) ? "<br>" : '<span class="feishu-note-gap"></span>';
    },
  },
});

export function annotationHtml(source: string): string {
  const tokens = markdown.lexer(source);
  const blocks = tokens.flatMap(token => {
    if (token.type !== "paragraph") return [token];
    const recovered = recoverTables(token.text);
    return recovered === token.text ? [token] : Array.from(markdown.lexer(recovered));
  });
  return markdown.parser(blocks);
}
