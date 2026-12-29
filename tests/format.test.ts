import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { inlineTransaction, selectionStyle, linkTarget } from "../src/toolbar/inline-format";
import { blockTransaction, convertLine } from "../src/toolbar/block-format";
import { searchCommands } from "../src/toolbar/commands";
import { anchors, findUnique, replacement, statuses, targetFor, updateSource, wrap, type Annotation } from "../src/annotations/annotation";
import { cleanHeadingText } from "../src/toc/headings";
import { annotationHtml } from "../src/annotations/markdown";

const select = (doc: string, anchor = 0, head = doc.length) => EditorState.create({ doc, selection: { anchor, head } });
const apply = (s: EditorState, tx: TransactionSpec | null) => tx ? s.update(tx).state : s;
const inline = (s: EditorState, action: Parameters<typeof inlineTransaction>[1], color?: string) =>
  apply(s, inlineTransaction(s, action, color));
const block = (s: EditorState, action: Parameters<typeof blockTransaction>[1]) => apply(s, blockTransaction(s, action));

test("inline marks preserve backward selection and toggle off", () => {
  for (const mark of ["bold", "strike", "italic", "underline", "code"] as const) {
    const s = inline(select("示例文本", 3, 1), mark);
    assert.equal(selectionStyle(s)[mark], true);
    assert.ok(s.selection.main.head < s.selection.main.anchor);
    assert.equal(s.sliceDoc(s.selection.main.from, s.selection.main.to), "例文");
    assert.equal(inline(s, mark).doc.toString(), "示例文本");
  }
});

test("multiline formatting preserves list, heading, quote, soft break and blank lines", () => {
  const source = "# 第一行\n\n  - [x] 第二行\\\n> 第三行";
  const s = inline(select(source), "bold");
  assert.equal(s.doc.toString(), "# **第一行**\n\n  - [x] **第二行**\\\n> **第三行**");
  assert.equal(inline(s, "bold").doc.toString(), source);
});

test("stack colors, emphasis and underline, reset each independently", () => {
  let s = select("前文本后", 1, 3);
  for (const mark of ["bold", "italic", "underline", "strike"] as const) s = inline(s, mark);
  s = inline(inline(s, "color", "#3370ff"), "background", "#ffdf5880");
  assert.deepEqual(selectionStyle(s), { bold: true, italic: true, underline: true, strike: true,
    color: "#3370ff", background: "#ffdf5880" });
  assert.equal(s.doc.toString().match(/<span/g)?.length, 1);
  s = inline(inline(s, "color"), "bold");
  assert.equal(selectionStyle(s).background, "#ffdf5880");
  assert.equal(selectionStyle(s).bold, undefined);
  assert.equal(inline(s, "clear").doc.toString(), "前文本后");
});

test("partial recolor splits a run without losing its other marks", () => {
  const wrap = (color: string, text: string) => `<span style="color: ${color}"><strong>${text}</strong></span>`;
  const doc = wrap("#3370ff", "一二三");
  const offset = doc.indexOf("二");
  const s = inline(select(doc, offset, offset + 1), "color", "#d83931");
  assert.equal(s.doc.toString(), wrap("#3370ff", "一") + wrap("#d83931", "二") + wrap("#3370ff", "三"));
});

test("convert existing formats and preserve task state, indentation and text", () => {
  assert.equal(convertLine("- [x] done", "task"), "- [x] done");
  assert.equal(convertLine("# [x] title", "paragraph"), "[x] title");
  assert.equal(convertLine("## 标题 ##", "h6"), "###### 标题");
  const source = "## 一\n- 二\n  - 三\n> 四\n\n五\n六";
  const s = block(select(source, source.lastIndexOf("六"), 0), "ordered");
  assert.equal(s.doc.toString(), "1. 一\n2. 二\n  1. 三\n3. 四\n\n1. 五\n六");
  assert.ok(s.selection.main.head < s.selection.main.anchor);
  assert.equal(block(block(s, "task"), "paragraph").doc.toString(), "一\n二\n  三\n四\n\n五\n六");
});

test("no edits to readonly notes or empty selections", () => {
  for (const s of [EditorState.create({ doc: "abc", selection: { anchor: 0, head: 3 },
    extensions: [EditorState.readOnly.of(true)] }), select("abc", 1, 1)]) {
    assert.equal(inlineTransaction(s, "clear"), null);
    assert.equal(blockTransaction(s, "ordered"), null);
  }
});

test("slash search supports Chinese, initials, aliases and fuzzy matches", () => {
  for (const [q, expected] of Object.entries({ "/h6":"h6", 标题:"h1", rw:"task", TODO:"task", bg:"table",
    代码:"code", gl:"callout", tp:"images", gs:"math", pyt:"python", tbl:"table", 正文:"paragraph" })) {
    assert.equal(searchCommands(q)[0]?.action, expected, q);
  }
  assert.equal(searchCommands("bt", ["h4"])[0].action, "h4");
  assert.deepEqual(searchCommands("zzz"), []);
});

test("link destinations, wiki links and embedded images survive bulk formatting", () => {
  const source = "[网站](https://example.org/a(b)) 与 [[笔记]] ![图](image.png)";
  const s = inline(select(source), "bold");
  assert.ok(s.doc.toString().startsWith("[**网站**](https://example.org/a(b))"));
  assert.equal(inline(s, "clear").doc.toString(), source);
});

test("mixed emphasis can be toggled without leaving stray delimiters", () => {
  const source = "开始 **重要** 结束";
  const s = inline(select(source), "italic");
  assert.equal(selectionStyle(s).italic, true);
  assert.equal(inline(s, "italic").doc.toString(), source);
  assert.equal(inline(s, "clear").doc.toString(), "开始 重要 结束");
});

test("add links outside HTML formatting and block markers, edit existing URL", () => {
  const s = inline(select("## 文字"), "background", "#ffdf5880");
  const t = linkTarget(s)!;
  assert.equal(t.from, 3);
  assert.equal(t.label, '<span style="background-color: #ffdf5880">文字</span>');
  assert.equal(linkTarget(select("- [ ] 任务"))?.label, "任务");
  assert.equal(linkTarget(select("[网站](https://example.org)", 1, 3))?.url, "https://example.org");
  assert.equal(linkTarget(select("多\n行")), null);
  assert.equal(linkTarget(select("[[内部链接]]", 2, 6)), null);
});

const note: Annotation = { id: "ab12", state: "question", text: "为什么？" };

test("annotation states and multiline text round-trip without injecting HTML or Markdown", () => {
  const text = '原样 &lt; &#10; "><img src=x>\n%% [[链接]] `code` \\ 🐳';
  for (const state of Object.keys(statuses) as Annotation["state"][]) {
    const html = wrap("解析 HTML", { ...note, text, state });
    assert.doesNotMatch(html, /<img|\n|%%|\[\[|`/);
    const parsed = findUnique(html, note.id)!;
    assert.equal(parsed.state, state);
    assert.equal(parsed.text, text);
    assert.equal(replacement(parsed, null), "解析 HTML");
    assert.equal(cleanHeadingText(html), "解析 HTML");
  }
});

test("annotate the selected occurrence, keep surrounding whitespace, block syntax and soft break", () => {
  const line = "> - [ ] 同一句 同一句\\";
  const offset = 17;
  const target = targetFor(line, offset, offset + line.indexOf(" 同一句\\"), offset + line.length)!;
  const result = line.slice(0, target.from - offset) + replacement(target, note) + line.slice(target.to - offset);
  assert.equal(result, "> - [ ] 同一句 " + wrap("同一句", note) + "\\");
  assert.equal(targetFor("#   标题 ^abc", 0, 0, 11)?.body, "标题");
});

test("annotation boundaries are exact and cannot be nested or partially overwritten", () => {
  const a = wrap("重复", note), b = wrap("重复", { ...note, id: "cd34" });
  const doc = "前" + a + b + "后";
  const p = doc.lastIndexOf("重复");
  assert.equal(targetFor(doc, 0, p, p + 2)?.existing?.id, "cd34");
  assert.equal(targetFor(doc, 0, 0, p), null);
  assert.equal(targetFor(doc, 0, 1, doc.length - 1), null);
  assert.equal(findUnique(a + a, note.id), null);
  assert.equal(findUnique(a.slice(0, -1), note.id), null);
  assert.equal(findUnique(a.slice(0, -7) + b, note.id), null);
  assert.equal(anchors(doc, 10)[1].from, 11 + a.length);
});

test("do not inject annotation markup into code, links, HTML attributes or across newlines", () => {
  for (const line of ["`文字`", "[文字](url)", "[[文字]]", "%%文字%%", '<span title="文字">原文</span>', "$文字$"]) {
    const at = line.indexOf("文字");
    assert.equal(targetFor(line, 0, at, at + 2), null, line);
  }
  assert.equal(targetFor("文字", 0, 0, 3), null);
  assert.equal(targetFor("文字", 0, 1, 1), null);
  assert.equal(targetFor("   ", 0, 0, 3), null);
});

test("editing a note or deleting its wrapper retains nested text colors and the rest of the file", () => {
  const body = '<span style="color: #3370ff">说明</span>正文';
  const before = "前文\r\n" + wrap(body, note) + "\r\n后文";
  const anchor = findUnique(before, note.id)!;
  const edited = replacement(anchor, { ...note, text: "有答案了", state: "understood" });
  assert.equal(findUnique(edited, note.id)?.body, body);
  assert.equal(updateSource(before, anchor, null), "前文\r\n" + body + "\r\n后文");
  assert.equal(updateSource("新增\n" + before, anchor, null), "新增\n前文\r\n" + body + "\r\n后文");
  assert.equal(updateSource(edited, anchor, null), null);
  assert.equal(updateSource(before + before, anchor, null), null);
});

test("bold text can be annotated, and inline formatting keeps the annotation intact", () => {
  assert.equal(targetFor("**重点**", 0, 0, 6)?.body, "重点");
  const doc = wrap("重点", note), start = doc.indexOf("重点");
  const s = select(doc, start, start + 2);
  assert.equal(linkTarget(s), null);
  const bold = inline(s, "bold");
  assert.equal(bold.doc.toString(), wrap("<strong>重点</strong>", note));
  assert.equal(inline(bold, "clear").doc.toString(), doc);
});

test("annotation preview renders the selection toolbar's styles and Markdown blocks", () => {
  const formatted = inline(inline(inline(select("重点"), "bold"), "underline"), "color", "#d83931");
  const source = "## 标题\n" + formatted.doc + "\n\n- 条目\n\n> 引用\n\n`行内代码`";
  const html = annotationHtml(source);
  assert.match(html, /<h2>标题<\/h2>/);
  assert.ok(html.includes('<span style="color: #d83931"><u><strong>重点</strong></u></span>'));
  assert.match(html, /<li>条目<\/li>/);
  assert.match(html, /<blockquote>/);
  assert.match(html, /<code>行内代码<\/code>/);
});

test("annotation preview distinguishes paragraph gaps from compact and indented breaks", () => {
  const result = annotationHtml("第一行\n    ↓\n第二行\\\n紧凑  \n换行");
  assert.equal((result.match(/feishu-note-gap/g) ?? []).length, 2);
  assert.ok(result.includes("    ↓"));
  assert.ok(result.includes("第二行<br>紧凑<br>换行"));
});

test("pasted comparison tables and Markdown tables render without rewriting the annotation", () => {
  const cells = [["能力", "dns-prefetch", "preconnect"], ["DNS 解析", "✅", "✅"], ["TCP 连接", "—", "✅"]];
  for (const separator of ["\t", " ", "|"]) {
    const rows = cells.map(row => row.join(separator));
    if (separator === "|") rows.splice(1, 0, "---|---|---");
    const text = "比较结果\n\n" + rows.join("\n");
    const saved = wrap("原文", { ...note, text });
    assert.equal(findUnique(saved, note.id)?.text, text);
    const html = annotationHtml(text);
    assert.equal((html.match(/<th>/g) ?? []).length, 3);
    assert.equal((html.match(/<td>/g) ?? []).length, 6);
    assert.ok(html.includes("<td>DNS 解析</td>"));
  }
  assert.doesNotMatch(annotationHtml("DNS 域名解析\nTCP 建立连接\n完成 ✅"), /<table>/);
  assert.doesNotMatch(annotationHtml("```\n名称\t状态\nDNS\t完成\n```"), /<table>/);
});

test("an annotation cannot embed remote images or arbitrary HTML on hover", () => {
  const html = annotationHtml('<img src="https://example.org/test">\n\n<script>x()</script>\n\n![贴图](https://example.org/image) [文字](javascript:test)');
  assert.doesNotMatch(html, /<img|<script|href=/);
  assert.match(html, /贴图 文字/);
});
