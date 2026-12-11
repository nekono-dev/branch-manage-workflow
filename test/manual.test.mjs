import assert from "node:assert/strict";
import test from "node:test";
import { parseConfig } from "../src/config.mjs";
import { gitGraph, manual } from "../src/manual.mjs";

const full = parseConfig({
  default: "dev/*",
  branches: {
    main: { role: "リリース", protected: true },
    develop: { role: "統合", parent: "main", protected: true },
    "dev/*": { parent: "develop" },
    "fix/*": { parent: "main" },
    "release/*": { role: "リリース版", parent: "main", pr: "none" },
  },
});

test("gitGraph は main を主線にし、develop を main へ PR でマージする", () => {
  const g = gitGraph(full);
  assert.match(g, /"mainBranchName":"main"/);
  assert.match(g, /branch "develop"/);
  assert.ok(g.indexOf('merge "dev/example"') < g.indexOf('merge "develop"'));
  assert.match(g, /merge "fix\/example"/);
});
test("PR を作らない枝（release/*）は main へ合流させない", () => {
  const g = gitGraph(full);
  assert.match(g, /branch "release\/example"/);
  assert.doesNotMatch(g, /merge "release\/example"/);
});
test("親のない固定名が複数あっても図を作れる", () => {
  const g = gitGraph(parseConfig({ branches: { main: {}, other: {} } }));
  assert.match(g, /gitGraph/);
});
test("マニュアルに表・図・手順が含まれる", () => {
  const m = manual(full);
  for (const k of [
    "## ブランチの種類",
    "```mermaid",
    "gitGraph",
    "start <名前>",
    "| `main` | リリース | 不可 | - | - |",
    "| `develop` | 統合 | 不可 | `main` | - |",
    "| `dev/*`（`start` の既定） | - | 可 | `develop` | 必ず作る |",
    "| `release/*` | リリース版 | 可 | `main` | 作らない |",
    "例: `start fix/<名前>`",
    ".worktree/dev-<名前>",
    "## 親の変更を取り込む",
    "`develop`（親: `main`）",
    "作業ブランチ同士の結合は自由",
  ])
    assert.ok(m.includes(k), k);
});
test("PR が任意のブランチは表に --pr と出る", () => {
  const m = manual(parseConfig({ branches: { main: { protected: true }, develop: { parent: "main", pr: "optional" } } }));
  assert.ok(m.includes("| `develop` | - | 可 | `main` | `--pr` を付けたときだけ作る |"));
});
test("図の init は色なし（グレー線・白地の文字枠）で、背景色に依存せず読める設定になる", () => {
  const g = gitGraph(full);
  const init = JSON.parse(g.split("\n")[0].replace(/^%%\{init: /, "").replace(/\}%%$/, ""));
  assert.equal(init.theme, "base");
  assert.ok(Object.entries(init.themeVariables).filter(([k]) => /^git\d$/.test(k)).every(([, v]) => v === "#7a7a7a"));
  assert.match(init.themeCSS, /stroke-width:2px/);
});
test("親を持つ保護ブランチが無い設定では「親の変更を取り込む」を出さない。default が無ければ完全名で案内する", () => {
  const m = manual(parseConfig({ branches: { main: { protected: true }, "release/*": { parent: "main", pr: "none" } } }));
  assert.ok(!m.includes("## 親の変更を取り込む"));
  assert.ok(m.includes("完全名（例: `release/v1`）"));
  assert.ok(!m.includes("例: `start fix/"));
});
