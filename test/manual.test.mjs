import assert from "node:assert/strict";
import test from "node:test";
import { TEMPLATES, parseConfig } from "../src/config.mjs";
import { gitGraph, manual, manualFiles } from "../src/manual.mjs";

const full = parseConfig({
  default: "dev/*",
  branches: {
    main: { protected: true },
    develop: { parent: "main", protected: true },
    "dev/*": { parent: "develop" },
    "fix/*": { parent: "main" },
    "release/*": { parent: "main", pr: "none" },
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
    "| `main` | 不可 | - | - |",
    "| `develop` | 不可 | `main` | - |",
    "| `dev/*`（`start` の既定） | 可 | `develop` | 必ず作る |",
    "| `release/*` | 可 | `main` | 作らない |",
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
  assert.ok(m.includes("| `develop` | 可 | `main` | `--pr` を付けたときだけ作る |"));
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
test("英語版は表・手順・親の取り込み・用語が英語で、設定のブランチ名が入る", () => {
  const m = manual(full, "en", "branch-rule_ja.md");
  for (const k of [
    "**English** | [日本語](branch-rule_ja.md)",
    "# Branch rules",
    "## Kinds of branches",
    "```mermaid",
    "| `develop` | Not allowed | `main` | - |",
    "| `dev/*` (default for `start`) | Allowed | `develop` | Always |",
    "| `release/*` | Allowed | `main` | Never |",
    "e.g. `start fix/<name>`",
    ".worktree/dev-<name>",
    "## Merging the parent into a branch",
    "`develop` (parent: `main`)",
    "## Glossary",
  ])
    assert.ok(m.includes(k), k);
  assert.ok(!/[ぁ-ん]/.test(m.replace(/日本語/g, ""))); // 切り替えリンクの「日本語」以外に日本語が残らない
});
test("日本語版の冒頭には英語版への切り替えリンクがある。リンクを渡さなければ付かない", () => {
  assert.ok(manual(full, "ja", "branch-rule.md").startsWith("**日本語** | [English](branch-rule.md)\n\n# ブランチ運用"));
  assert.ok(manual(full).startsWith("# ブランチ運用"));
});
test("出力先: 設定の manualFile が英語版、日本語版は拡張子の前に _ja を付ける", () => {
  assert.deepEqual(manualFiles("docs/branch-rule.md"), { en: "docs/branch-rule.md", ja: "docs/branch-rule_ja.md" });
  assert.deepEqual(manualFiles("guide/x"), { en: "guide/x", ja: "guide/x_ja" });
});

test("宛先が複数ある枝は、すべての宛先へ合流し、表と説明に宛先が出る", () => {
  const c = parseConfig(TEMPLATES.gitflow);
  const g = gitGraph(c);
  assert.match(g, /checkout "main"\n  merge "release\/example" tag: "PR"/);
  assert.match(g, /checkout "develop"\n  merge "release\/example" tag: "PR"/);
  const m = manual(c);
  assert.ok(m.includes("| `release/*` | 可 | `develop`（PR の宛先: `main`、`develop`） | 必ず作る |"));
  assert.ok(m.includes("- `hotfix/*`: `main` から切り、PR の宛先は `main`、`develop`\n"));
});

test("cgflow: feature は develop / hotfix の例から分岐して合流し、表と説明に親の指定方法が出る", () => {
  const c = parseConfig(TEMPLATES.cgflow);
  const g = gitGraph(c);
  assert.ok(g.indexOf('merge "feature/001/example"') < g.indexOf('merge "develop/001"'));
  assert.match(g, /merge "feature\/002\/example"/);
  const m = manual(c);
  assert.ok(m.includes("| `feature/*` | 可 | `develop/*` / `hotfix/*` | 必ず作る |"));
  assert.ok(m.includes("| `develop/*` | 不可 | `main` | 必ず作る |"));
  assert.ok(m.includes("名前は `feature/<ID>/<名前>`"));
  assert.ok(manual(c, "en").includes("Name it `feature/<id>/<name>`"));
});

test("gitflow: develop から main への合流は描かず、release は main → develop の順に合流する", () => {
  const g = gitGraph(parseConfig(TEMPLATES.gitflow));
  assert.doesNotMatch(g, /merge "develop"/);
  assert.match(g, /checkout "main"\n  merge "release\/example" tag: "PR"\n  checkout "develop"\n  merge "release\/example"/);
});

test("合流点や分岐点からは、コミットを挟んでから枝を分ける（線が重ならないように）", () => {
  for (const [name, raw] of Object.entries(TEMPLATES)) {
    const g = gitGraph(parseConfig(raw));
    assert.doesNotMatch(g, /merge [^\n]+\n(  checkout [^\n]+\n)?  branch /, name);
  }
  const g = gitGraph(parseConfig(TEMPLATES.gitflow));
  assert.match(g, /checkout "develop"\n  commit\n  branch "release\/example"/);
  assert.match(g, /checkout "main"\n  commit\n  branch "hotfix\/example"/);
});
