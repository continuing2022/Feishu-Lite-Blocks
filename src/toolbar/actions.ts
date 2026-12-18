import { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { App, TFile } from "obsidian";
import { prefixes, convertLine } from "./block-format";

const blocks = {
  code: ["```\n\n```", 4],
  python: ["```python\n\n```", 10],
  math: ["$$\n\n$$", 3],
  callout: ["> [!info]\n> ", 12],
  divider: ["---", 4],
} as const;

export type InsertAction = keyof typeof prefixes | keyof typeof blocks | "link";
export type ToolbarAction = InsertAction | "images" | "files" | "table";

export interface InsertTarget {
  position: number;
  slash: boolean;
}

function lineText(text: string, slashOffset: number | null): string {
  return slashOffset === null ? text : text.slice(0, slashOffset) + text.slice(slashOffset + 1);
}

function replaceLine(view: EditorView, target: InsertTarget, action: keyof typeof prefixes): void {
  const line = view.state.doc.lineAt(target.position);
  const text = lineText(line.text, target.slash ? target.position - line.from : null);
  const insert = convertLine(text, action);
  view.dispatch({
    changes: { from: line.from, to: line.to, insert },
    selection: { anchor: line.from + insert.length },
    scrollIntoView: true,
    userEvent: "input",
  });
}

export function insertBlock(
  view: EditorView, target: InsertTarget, markdown: string, offset = markdown.length,
): void {
  const { state } = view;
  const line = state.doc.lineAt(target.position);
  const text = lineText(line.text, target.slash ? target.position - line.from : null);
  const isEmpty = !text.trim();
  const start = isEmpty ? line.from : line.to;
  const previousText = line.number > 1 ? state.doc.line(line.number - 1).text : "";
  const leading = isEmpty ? (previousText.trim() ? "\n" : "") : "\n\n";
  const hasNextLine = line.number < state.doc.lines;
  const nextHasText = hasNextLine && Boolean(state.doc.line(line.number + 1).text.trim());
  const trailing = nextHasText || (!hasNextLine && offset > markdown.length) ? "\n" : "";
  const insert = Text.of((leading + markdown + trailing).split("\n"));
  const anchor = start + leading.length + offset;

  view.dispatch({
    changes: { from: start, to: line.to, insert },
    selection: { anchor },
    scrollIntoView: true,
    userEvent: "input",
  });
}

function insertLink(view: EditorView, target: InsertTarget): void {
  const label = "链接文本";
  const from = target.position;
  view.dispatch({
    changes: { from, to: from + Number(target.slash), insert: `[${label}](https://)` },
    selection: { anchor: from + 1, head: from + 1 + label.length },
    scrollIntoView: true,
    userEvent: "input",
  });
}

export function applyAction(view: EditorView, target: InsertTarget, action: InsertAction): void {
  if (action === "link") insertLink(view, target);
  else if (action in prefixes) replaceLine(view, target, action as keyof typeof prefixes);
  else {
    const [markdown, offset] = blocks[action as keyof typeof blocks];
    insertBlock(view, target, markdown, offset);
  }
}

export function insertTable(view: EditorView, target: InsertTarget, rows: number, columns: number): void {
  const cellRow = "| " + Array(columns).fill("").join(" | ") + " |";
  const separator = "| " + Array(columns).fill("---").join(" | ") + " |";
  const markdown = [cellRow, separator, ...Array(Math.max(2, rows) - 1).fill(cellRow)].join("\n");
  insertBlock(view, target, markdown, 2);
}

const imageExtensions = "png,jpg,jpeg,gif,webp,svg,bmp,avif";
const previewExtensions = new Set(["mp4", "webm", "mov", "ogv", "mp3", "wav", "m4a", "ogg", "pdf"]);

export function chooseFiles(document: Document, images: boolean, signal: AbortSignal): Promise<File[]> {
  if (signal.aborted) return Promise.resolve([]);
  return new Promise(resolve => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    if (images) input.accept = `image/*,${imageExtensions.split(",").map(ext => `.${ext}`).join(",")}`;
    input.hidden = true;
    document.body.append(input);

    const finish = () => {
      const files = signal.aborted ? [] : Array.from(input.files ?? []);
      input.remove();
      signal.removeEventListener("abort", finish);
      resolve(files);
    };

    input.addEventListener("change", finish, { once: true });
    input.addEventListener("cancel", finish, { once: true });
    signal.addEventListener("abort", finish, { once: true });
    input.click();
  });
}

interface ImportedFiles {
  links: string[];
  failures: string[];
}

export async function importAttachments(
  app: App, note: TFile, files: File[], images: boolean, signal: AbortSignal,
): Promise<ImportedFiles> {
  const links: string[] = [];
  const failures: string[] = [];
  for (const file of files) {
    if (signal.aborted) break;
    try {
      const bytes = await file.arrayBuffer();
      if (signal.aborted) break;
      const name = file.name.replace(/[\\/:*?"<>|#^\[\]\u0000-\u001f]/g, "-");
      const path = await app.fileManager.getAvailablePathForAttachment(name, note.path);
      if (signal.aborted) break;
      const attachment = await app.vault.createBinary(path, bytes);
      const link = app.metadataCache.fileToLinktext(attachment, note.path, false);
      const embed = images || previewExtensions.has(attachment.extension.toLowerCase());
      links.push(`${embed ? "!" : ""}[[${link}]]`);
    } catch (error) {
      failures.push(file.name);
      console.error("Feishu Lite Blocks: attachment import failed", error);
    }
  }
  return { links, failures };
}
