import test from "node:test";
import assert from "node:assert/strict";
import { blocksOf, toolResult } from "../content.js";

const PIC = Buffer.from("not really a jpeg").toString("base64");

test("an ordinary answer goes on as before: text and structuredContent", () => {
  const r = toolResult({ count: 2 });
  assert.deepEqual(r.structuredContent, { count: 2 });
  assert.equal(r.content[0].type, "text");
  assert.equal(JSON.parse(r.content[0].text).count, 2);
  assert.deepEqual(toolResult("refused", true), { content: [{ type: "text", text: "refused" }], isError: true });
  assert.equal(toolResult([1, 2]).structuredContent, undefined);
});

test("a file's text and pictures go on as blocks, once, with no structuredContent", () => {
  const r = toolResult({ _content: [{ type: "text", text: "File: Bill.pdf\n\npage one" }, { type: "image", data: PIC, mimeType: "image/jpeg" }] });
  assert.deepEqual(r, { content: [{ type: "text", text: "File: Bill.pdf\n\npage one" }, { type: "image", data: PIC, mimeType: "image/jpeg" }] });
});

test("only text and real pictures are passed on", () => {
  const blocks = blocksOf({ _content: [
    { type: "text", text: "kept" }, { type: "text", text: "" }, { type: "text", text: 5 }, null, "x",
    { type: "image", data: PIC, mimeType: "image/svg+xml" }, { type: "image", data: "not base64 !!", mimeType: "image/png" },
    { type: "image", data: "A".repeat(4_000_001), mimeType: "image/png" }, { type: "resource", uri: "https://x" },
    { type: "image", data: PIC, mimeType: "image/png", extra: "dropped" },
  ] });
  assert.deepEqual(blocks, [{ type: "text", text: "kept" }, { type: "image", data: PIC, mimeType: "image/png" }]);
});

test("nothing usable in the blocks: the answer goes on as an ordinary one", () => {
  assert.equal(blocksOf({ _content: [] }), null);
  assert.equal(blocksOf({ _content: "text" }), null);
  assert.equal(blocksOf(null), null);
  assert.ok(toolResult({ _content: [{ type: "video" }] }).structuredContent);
  // an error is never blocks
  assert.equal(toolResult({ _content: [{ type: "text", text: "x" }] }, true).isError, true);
});

test("at most twelve blocks", () => {
  const many = { _content: Array.from({ length: 30 }, (_, i) => ({ type: "text", text: `t${i}` })) };
  assert.equal(blocksOf(many).length, 12);
});
