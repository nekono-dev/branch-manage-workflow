import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { loadConfig } from "../src/config.mjs";

const dirWith = (obj) => {
  const d = mkdtempSync(path.join(tmpdir(), "bmw-c-"));
  if (obj !== undefined) writeFileSync(path.join(d, "config.json"), typeof obj === "string" ? obj : JSON.stringify(obj));
  return d;
};

test("ファイルなしは既定値", () => assert.deepEqual(loadConfig(dirWith()), { bases: ["main"], defaultBase: "main", manualFile: "docs/BRANCHES.md", baseInfo: { main: { role: "", mergesTo: null, prefix: "dev/" } } }));
test("defaultBase 省略時は bases の先頭", () => assert.equal(loadConfig(dirWith({ bases: ["develop", "main"] })).defaultBase, "develop"));
test("defaultBase が bases に無いと例外", () => assert.throws(() => loadConfig(dirWith({ bases: ["main"], defaultBase: "x" })), /not in bases/));
test("bases が空だと例外", () => assert.throws(() => loadConfig(dirWith({ bases: [] })), /bases/));
test("壊れた JSON は例外", () => assert.throws(() => loadConfig(dirWith("{")), /invalid JSON/));

test("起点ごとの prefix を読み、未指定は既定の dev/", () => {
  const c = loadConfig(dirWith({ bases: { develop: { mergesTo: "main" }, main: { prefix: "fix/" } } }));
  assert.equal(c.baseInfo.develop.prefix, "dev/");
  assert.equal(c.baseInfo.main.prefix, "fix/");
});
test("トップレベルの prefix は廃止（移行を案内する例外）", () => assert.throws(() => loadConfig(dirWith({ prefix: "dev/", bases: ["main"] })), /top-level prefix was removed/));
test("空の prefix は例外", () => assert.throws(() => loadConfig(dirWith({ bases: { main: { prefix: "" } } })), /prefix/));

test("manualFile は相対パスのみ（絶対パスと .. は例外）", () => {
  assert.equal(loadConfig(dirWith({ bases: ["main"], manualFile: "guide/x.md" })).manualFile, "guide/x.md");
  assert.throws(() => loadConfig(dirWith({ manualFile: "/etc/x.md" })), /manualFile/);
  assert.throws(() => loadConfig(dirWith({ manualFile: "a/../../x.md" })), /manualFile/);
});
