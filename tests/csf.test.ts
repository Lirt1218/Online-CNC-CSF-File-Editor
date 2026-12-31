import test from "node:test";
import assert from "node:assert/strict";
import { compileCsf, parseCsf, parseCsfJson, labelHasExtraValue } from "../src/utils/csf.ts";

// Hand-constructed synthetic records independent of the production writer.
const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};
const ascii = (s: string) => Buffer.from(s, "latin1");
const str = (value: string, extra?: string) => {
  const encrypted = Buffer.from(value, "utf16le").map(byte => byte ^ 255);
  return Buffer.concat([ascii(extra === undefined ? " RTS" : "WRTS"), u32(value.length), encrypted,
    ...(extra === undefined ? [] : [u32(extra.length), ascii(extra)])]);
};
const lbl = (name: string, ...strings: Buffer[]) => Buffer.concat([
  ascii(" LBL"), u32(strings.length), u32(name.length), ascii(name), ...strings,
]);
const csf = (labels: Buffer[], strings: number, reserved = 0x12345678) => Buffer.concat([
  ascii(" FSC"), u32(3), u32(labels.length), u32(strings), u32(reserved), u32(9), ...labels,
]);
const parse = (bytes: Uint8Array) => parseCsf(Uint8Array.from(bytes).buffer);
const fixture = csf([
  lbl("TXT:UNICODE", str("你好😀\r\n\u0000")),
  lbl("TXT:EMPTY_EXTRA", str("a", "")),
  lbl("TXT:SPACE_EXTRA", str("b", "  ")),
  lbl("TXT:RAW\u00e9", str("c", "\u0081\u00ff")),
  lbl("TXT:EMPTY_PAIR"),
  lbl("TXT:EMPTY_TEXT", str("")),
], 5);

test("independent fixture preserves encodings, metadata and unusual records byte-for-byte", () => {
  const parsed = parse(fixture);
  assert.equal(parsed.reserved, 0x12345678);
  assert.equal(parsed.language, 9);
  assert.equal(parsed.labels[0].value, "你好😀\r\n\u0000");
  assert.equal(parsed.labels[1].extraValue, "");
  assert.equal(labelHasExtraValue(parsed.labels[1]), true);
  assert.equal(parsed.labels[2].extraValue, "  ");
  assert.equal(parsed.labels[3].extraValue, "\u0081\u00ff");
  assert.equal(parsed.labels[4].hasString, false);
  assert.equal(parsed.labels[5].value, "");
  assert.deepEqual(Buffer.from(compileCsf(parsed)), fixture);
  assert.deepEqual(Buffer.from(compileCsf(parseCsfJson(JSON.parse(JSON.stringify(parsed))))), fixture);
});

test("all truncated lengths fail, including boundaries between complete labels", () => {
  for (let n = 0; n < fixture.length; n++) {
    assert.throws(() => parse(fixture.subarray(0, n)), /./, `prefix at ${n} should fail`);
  }
});
test("invalid magic, label count, string count, trailing data, and unsupported pairs fail", () => {
  for (const [offset, value] of [[0, 0], [8, 0xffffffff], [12, 123], [24, 0], [28, 99]]) {
    const corrupt = Buffer.from(fixture);
    corrupt.writeUInt32LE(value, offset);
    assert.throws(() => parse(corrupt));
  }
  assert.throws(() => parse(Buffer.concat([fixture, Buffer.from([0])])), /trailing/i);
  assert.throws(() => parse(csf([lbl("TXT:PAIR", str("first"), str("second"))], 2)), /at most one/);
});

test("empty table and legacy JSON remain supported", () => {
  const empty = csf([], 0);
  assert.deepEqual(Buffer.from(compileCsf(parse(empty))), empty);
  const parsed = parseCsfJson({ labels: [
    { id: "same", name: "TXT:A", value: "A", extraValue: "" },
    { id: "same", name: "TXT:B", value: "B", extraValue: "" },
  ] });
  assert.equal(parsed.version, 3);
  assert.equal(parsed.language, 0);
  assert.notEqual(parsed.labels[0].id, parsed.labels[1].id);
  assert.equal(labelHasExtraValue(parsed.labels[0]), false);
});

test("malformed JSON and unrepresentable binary fields fail, instead of coercion or data loss", () => {
  for (const input of [
    null, {}, { labels: [null] }, { labels: [{name:"TXT:A", value:7}] },
    { labels: [], version: -1 }, { labels: [], version: "3" },
    { labels: [], language: 1.5 }, { labels: [], reserved: 2 ** 32 },
    { labels: [{ name: "中文", value: "fine" }] },
    { labels: [{ name:"TXT:A", value:"fine", extraValue:"中文" }] },
    { labels: [{ name:"TXT:A", value:"fine", hasString:false }] },
  ]) assert.throws(() => parseCsfJson(input));
  const parsed = parse(fixture);
  assert.throws(() => compileCsf({ ...parsed, version: -1 }));
  assert.throws(() => compileCsf({ ...parsed, labels: [{ id:"x", name:"中文", value:"A" }] }), /8-bit/);
});

test("huge claimed string length does not allocate memory", () => {
  const invalid = csf([lbl("A", Buffer.concat([ascii(" RTS"), u32(0xffffffff)]))], 1);
  assert.throws(() => parse(invalid), /Unexpected end of file/);
});
