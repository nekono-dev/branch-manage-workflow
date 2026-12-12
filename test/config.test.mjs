import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { INITIAL_CONFIG, TEMPLATES, isDirectType, loadConfig, parseConfig, resolveBranch } from "../src/config.mjs";

const dirWith = (obj) => {
  const d = mkdtempSync(path.join(tmpdir(), "bmw-c-"));
  if (obj !== undefined) writeFileSync(path.join(d, "config.json"), typeof obj === "string" ? obj : JSON.stringify(obj));
  return d;
};
const P = (branches, extra = {}) => parseConfig({ branches, ...extra });

test("ファイルなしは初期設定", () => assert.deepEqual(loadConfig(dirWith()), parseConfig(INITIAL_CONFIG)));
test("壊れた JSON は例外", () => assert.throws(() => loadConfig(dirWith("{")), /invalid JSON/));

test("既定値はどのブランチでも同じ（protected=false / pr=required）", () => {
  const c = P({ main: { protected: true }, develop: { parent: "main" }, "dev/*": { parent: "develop" } });
  assert.deepEqual([c.branches.develop.protected, c.branches.develop.pr], [false, "required"]);
  assert.deepEqual([c.branches["dev/*"].protected, c.branches["dev/*"].pr], [false, "required"]);
  assert.deepEqual([c.branches.main.protected, c.branches.main.pr], [true, "required"]);
  assert.equal(c.branches["dev/*"].prefix, "dev/");
});

test("旧形式（bases / defaultBase / prefix）は移行を案内する例外", () => {
  for (const k of ["bases", "defaultBase", "prefix"]) assert.throws(() => parseConfig({ [k]: "x", branches: { main: {} } }), /was removed/);
});
test("branches が空・不正だと例外", () => {
  assert.throws(() => parseConfig({}), /branches/);
  assert.throws(() => P({}), /branches/);
});
test("キーの形式: パターンは末尾 /* のみ", () => {
  assert.throws(() => P({ "a*": { parent: "main" }, main: {} }), /pattern ending/);
  assert.throws(() => P({ "*/a": { parent: "main" }, main: {} }), /pattern ending/);
  assert.throws(() => P({ "a/*/b": { parent: "main" }, main: {} }), /pattern ending/);
});
test("値の型と列挙を検証する", () => {
  assert.throws(() => P({ main: { protected: "yes" } }), /protected/);
  assert.throws(() => P({ main: { pr: "always" } }), /pr of/);
  assert.throws(() => P({ main: {}, a: { parent: "" } }), /parent/);
});
test("パターンには parent が必須", () => assert.throws(() => P({ "dev/*": {} }), /requires parent/));
test("parent は branches にあるもののみ。固定名の枝はパターンを親にできない", () => {
  assert.throws(() => P({ main: {}, "dev/*": { parent: "nope" } }), /parent "nope"/);
  assert.throws(() => P({ main: {}, "a/*": { parent: "main" }, b: { parent: "a/*" } }), /only for a pattern/);
});
test("parent の循環は例外", () => assert.throws(() => P({ a: { parent: "b" }, b: { parent: "a" } }), /cycle/));
test("パターンの重なりと、パターンに該当する固定名は例外", () => {
  assert.throws(() => P({ main: {}, "a/*": { parent: "main" }, "a/b/*": { parent: "main" } }), /overlap/);
  assert.throws(() => P({ main: {}, "dev/*": { parent: "main" }, "dev/x": {} }), /matches pattern/);
});
test("直接コミット型は、直接コミット型の子にできない（作業ブランチならよい）", () => {
  const ok = { main: { protected: true }, develop: { parent: "main", pr: "optional" } };
  assert.throws(() => P({ ...ok, "release/*": { parent: "develop", pr: "none" } }), /cannot be cut from/);
  assert.doesNotThrow(() => P({ ...ok, "dev/*": { parent: "develop" } }));
  assert.doesNotThrow(() => P({ ...ok, "release/*": { parent: "main", pr: "none" } }));
});
test("default は parent を持つパターンのみ", () => {
  assert.throws(() => P({ main: {}, "dev/*": { parent: "main" } }, { default: "main" }), /default/);
  assert.throws(() => P({ main: {}, "dev/*": { parent: "main" } }, { default: "x/*" }), /default/);
  assert.equal(P({ main: {}, "dev/*": { parent: "main" } }, { default: "dev/*" }).default, "dev/*");
});

test("resolveBranch: 固定名を優先し、パターンは接頭辞で引く", () => {
  const c = P({ main: { protected: true }, "release/*": { parent: "main", pr: "none" } });
  assert.equal(resolveBranch(c, "main").key, "main");
  assert.equal(resolveBranch(c, "release/v0.1").key, "release/*");
  assert.equal(resolveBranch(c, "release/"), null); // 接頭辞だけは該当しない
  assert.equal(resolveBranch(c, "releases/x"), null);
  assert.equal(resolveBranch(c, "feature/x"), null);
  assert.ok(isDirectType(resolveBranch(c, "release/v1")));
  assert.ok(!isDirectType(resolveBranch(c, "main")));
});

test("manualFile は相対パスのみ（絶対パスと .. は例外）", () => {
  assert.equal(P({ main: {} }, { manualFile: "guide/x.md" }).manualFile, "guide/x.md");
  assert.throws(() => P({ main: {} }, { manualFile: "/etc/x.md" }), /manualFile/);
  assert.throws(() => P({ main: {} }, { manualFile: "a/../../x.md" }), /manualFile/);
});

test("雛形はすべて読み込める。target の省略時は parent だけ", () => {
  for (const [name, raw] of Object.entries(TEMPLATES)) assert.doesNotThrow(() => parseConfig(raw), name);
  const c = parseConfig(TEMPLATES.gitflow);
  assert.deepEqual(c.branches["release/*"].target, ["main", "develop"]);
  assert.deepEqual(c.branches["hotfix/*"].target, ["main", "develop"]);
  assert.deepEqual(c.branches["feature/*"].target, ["develop"]);
  assert.deepEqual(c.branches.main.target, []);
});
test("target は branches にある固定名のリストだけを指定でき、pr: none とは併用できない", () => {
  const base = { main: { protected: true }, "dev/*": { parent: "main" } };
  for (const target of ["main", [], ["nope"], ["dev/*"], ["main", "main"], [1]])
    assert.throws(() => P({ ...base, "release/*": { parent: "main", target } }), /target/, JSON.stringify(target));
  assert.throws(() => P({ ...base, "release/*": { parent: "main", target: ["main"], pr: "none" } }), /target/);
});

test("パターンを親にできるのはパターンだけで、target は併用できない", () => {
  const base = { main: { protected: true }, "develop/*": { parent: "main", protected: true } };
  const c = P({ ...base, "feature/*": { parent: ["develop/*"] } });
  assert.deepEqual([c.branches["feature/*"].nested, c.branches["feature/*"].parent], [true, null]);
  assert.throws(() => P({ ...base, x: { parent: "develop/*" } }), /pattern/);
  assert.throws(() => P({ ...base, "feature/*": { parent: ["develop/*", "main"] } }), /pattern/);
  assert.throws(() => P({ ...base, "feature/*": { parent: "develop/*", target: ["main"] } }), /target/);
  assert.throws(() => P({ ...base, "feature/*": { parent: "develop/*" }, "task/*": { parent: "feature/*" } }), /fixed branch/);
});
