import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { inlineTransaction, selectionStyle, linkTarget } from "../src/toolbar/inline-format";
import { blockTransaction, convertLine } from "../src/toolbar/block-format";
import { searchCommands } from "../src/toolbar/commands";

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
