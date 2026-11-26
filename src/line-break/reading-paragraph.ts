import type { MarkdownPostProcessorContext } from "obsidian";
import { hasHardBreak } from "./soft-break-cm6";

interface Boundary {
  text: Text;
  offset: number;
  br: HTMLBRElement | null;
}

function renderedBoundaries(paragraph: HTMLParagraphElement): Boundary[] {
  const walker = paragraph.ownerDocument.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT, {
    acceptNode: node => node.parentElement?.closest("code, svg, mjx-container, .math, .internal-embed")
      ? NodeFilter.FILTER_REJECT
      : NodeFilter.FILTER_ACCEPT,
  });
  const result: Boundary[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    for (let offset = text.data.indexOf("\n"); offset !== -1; offset = text.data.indexOf("\n", offset + 1)) {
      const previous = offset === 0 ? text.previousSibling : null;
      const br = previous?.nodeName === "BR" ? previous as HTMLBRElement : null;
      result.push({ text, offset, br });
    }
  }
  return result;
}

function sourceBreaks(source: string): boolean[] {
  // Inline code and Obsidian comments can consume source newlines without rendering a separator.
  const inlineCodeAndComments = /%%[\s\S]*?%%|(?<![\\`])(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g;
  const lines = source.replace(inlineCodeAndComments, "x").split(/\r?\n/);
  return lines.slice(0, -1).map(hasHardBreak);
}

function splitAt(paragraph: HTMLParagraphElement, boundary: Boundary): void {
  const range = paragraph.ownerDocument.createRange();
  range.setStart(boundary.text, boundary.offset + 1);
  range.setEnd(paragraph, paragraph.childNodes.length);
  const suffix = range.extractContents();

  if (boundary.br) range.setStartBefore(boundary.br);
  else range.setStart(boundary.text, boundary.offset);
  range.setEnd(paragraph, paragraph.childNodes.length);
  range.deleteContents();

  const next = paragraph.cloneNode(false) as HTMLParagraphElement;
  next.removeAttribute("id");
  next.append(suffix);
  paragraph.after(next);
}

let lastSource = "";
let lastSourceLines: string[] = [];

export function splitReadingParagraphs(element: HTMLElement, context: MarkdownPostProcessorContext): void {
  if (!element.matches(".el-p, .el-h1")) return;
  const section = context.getSectionInfo(element);
  if (!section) return;
  if (element.classList.contains("el-h1")) {
    element.classList.toggle("feishu-first-line", section.lineStart === 0);
    return;
  }
  if (section.text !== lastSource) {
    lastSource = section.text;
    lastSourceLines = section.text.split(/\r?\n/);
  }
  const paragraphs = element.querySelectorAll<HTMLParagraphElement>(":scope > p");
  const source = lastSourceLines.slice(section.lineStart, section.lineEnd + 1).join("\n").trimEnd();
  const kinds = source && paragraphs.length === 1 ? sourceBreaks(source) : [];

  for (const paragraph of paragraphs) {
    const boundaries = renderedBoundaries(paragraph);
    const canMatchSource = kinds.length === boundaries.length;
    for (let index = boundaries.length - 1; index >= 0; index--) {
      const boundary = boundaries[index];
      if (!boundary.br || (canMatchSource && !kinds[index])) splitAt(paragraph, boundary);
    }
  }

  for (const paragraph of element.querySelectorAll(":scope > p")) {
    const hasText = Array.from(paragraph.childNodes).some(node =>
      node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
    if (paragraph.childElementCount === 1 && !hasText) {
      paragraph.classList.add("feishu-image-line");
    }
  }
}
