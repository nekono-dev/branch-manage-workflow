import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { loadConfig } from "../src/config.mjs";
import { gitGraph, manual } from "../src/manual.mjs";

const cfgOf = (obj) => {
  const d = mkdtempSync(path.join(tmpdir(), "bmw-m-"));
  writeFileSync(path.join(d, "config.json"), JSON.stringify(obj));
  return loadConfig(d);
};
const full = { bases: { develop: { role: "統合", mergesTo: "main", prefix: "dev/" }, main: { role: "リリース", prefix: "fix/" } }, defaultBase: "develop" };

test("オブジェクト形式の bases を読み、配列に正規化する", () => {
  const c = cfgOf(full);
  assert.deepEqual(c.bases, ["develop", "main"]);
  assert.equal(c.baseInfo.develop.mergesTo, "main");
});
test("反映先が bases に無い／循環すると例外", () => {
  assert.throws(() => cfgOf({ bases: { a: { mergesTo: "x" } } }), /not in bases/);
  assert.throws(() => cfgOf({ bases: { a: { mergesTo: "b" }, b: { mergesTo: "a" } } }), /cycle/);
});
test("gitGraph は軸を主線にし、develop を main へ PR でマージする", () => {
  const g = gitGraph(cfgOf(full));
  assert.match(g, /"mainBranchName":"main"/);
  assert.match(g, /branch "develop"/);
  assert.ok(g.indexOf('merge "dev/for-develop"') < g.indexOf('merge "develop"'));
  assert.match(g, /merge "fix\/for-main"/); // main から切る作業ブランチは main の接頭辞
});
test("配列形式でも図を作れる（すべて軸）", () => {
  const g = gitGraph(cfgOf({ bases: ["main", "develop"] }));
  assert.match(g, /branch "develop"/);
  assert.doesNotMatch(g, /merge "develop"/);
});
test("マニュアルに表・図・手順が含まれる", () => {
  const m = manual(cfgOf(full));
  for (const k of ["## 起点ブランチ", "```mermaid", "gitGraph", "start <名前>", "`develop` | 統合 | はい（既定） | `dev/*` | `main`", "`main` | リリース | はい | `fix/*` | -", "作業ブランチ同士の結合は自由"]) assert.ok(m.includes(k), k);
});

test("図の init は色なし（黒白）の設定になる", () => {
  const g = gitGraph(cfgOf(full));
  const init = JSON.parse(g.split("\n")[0].replace(/^%%\{init: /, "").replace(/\}%%$/, ""));
  assert.equal(init.theme, "base");
  assert.ok(Object.entries(init.themeVariables).filter(([k]) => /^git\d$/.test(k)).every(([, v]) => v === "#000000"));
  assert.match(init.themeCSS, /stroke-width:2px/);
});
