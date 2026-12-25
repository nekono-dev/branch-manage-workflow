import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { SETUP_PRESETS } from "../src/config.mjs";

const BMW = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/bmw.mjs");
const install = (repo, ...a) => execFileSync("node", [BMW, "install", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

test("install でマニュアルが生成され、再実行で設定の変更が反映される", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "bmw-i-"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  const out = install(repo, "--template", "oneflow");
  const manualFile = path.join(repo, "docs/branch-rule_ja.md"); // 日本語版
  const enFile = path.join(repo, "docs/branch-rule.md"); // 英語版
  assert.match(out, /docs\/branch-rule\.md: generated/);
  assert.match(out, /docs\/branch-rule_ja\.md: generated/);
  assert.match(readFileSync(manualFile, "utf8"), /\| `feature\/\*`（`start` の既定） \| 可 \| `main` \|/);
  // 英語版と日本語版は、冒頭の切り替えリンクで互いに行き来できる
  assert.ok(readFileSync(manualFile, "utf8").startsWith("**日本語** | [English](branch-rule.md)\n"));
  assert.ok(readFileSync(enFile, "utf8").startsWith("**English** | [日本語](branch-rule_ja.md)\n"));
  assert.match(readFileSync(enFile, "utf8"), /\| `feature\/\*` \(default for `start`\) \| Allowed \| `main` \| Always \|/);

  // 設定を変えて更新（再 install）すると、マニュアルも更新される。config.json は上書きされない
  const cfg = path.join(repo, ".branch-manage-workflow/config.json");
  writeFileSync(cfg, JSON.stringify({ branches: { main: { protected: true }, develop: { parent: "main", protected: true }, "dev/*": { parent: "develop" } }, default: "dev/*" }));
  install(repo);
  const m = readFileSync(manualFile, "utf8");
  assert.match(m, /\| `develop` \| 不可 \| `main` \|/);
  assert.match(m, /\| `dev\/\*`（`start` の既定） \| 可 \| `develop` \|/);
  assert.match(readFileSync(cfg, "utf8"), /develop/);
});

test("設定が不正でも install は止まらず、マニュアル生成だけ skipped になる", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "bmw-i-"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  install(repo);
  writeFileSync(path.join(repo, ".branch-manage-workflow/config.json"), "{ broken");
  const out = install(repo);
  assert.match(out, /branch-rule\.md, docs\/branch-rule_ja\.md: skipped/);
  assert.ok(existsSync(path.join(repo, ".branch-manage-workflow/bmw.mjs")));
});

test("manualFile で出力先を変えられ、リポジトリ外への出力は拒否される", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "bmw-i-"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  install(repo);
  const cfg = path.join(repo, ".branch-manage-workflow/config.json");
  writeFileSync(cfg, JSON.stringify({ branches: { main: {} }, manualFile: "guide/branches.md" }));
  assert.match(install(repo), /guide\/branches\.md: generated/);
  assert.ok(existsSync(path.join(repo, "guide/branches.md")));
  assert.ok(existsSync(path.join(repo, "guide/branches_ja.md"))); // 日本語版は同じ場所の _ja 付き
  writeFileSync(cfg, JSON.stringify({ branches: { main: {} }, manualFile: "../out.md" }));
  assert.match(install(repo), /skipped \(config: manualFile/);
  assert.ok(!existsSync(path.join(repo, "../out.md")));
});

test("manual: --lang 省略で日本語・英語の両方を出力し、--out では2ファイルに切り替えリンク付きで保存する", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "bmw-i-"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  install(repo);
  const bmw = path.join(repo, ".branch-manage-workflow/bmw.mjs");
  const run = (...a) => execFileSync("node", [bmw, "manual", ...a], { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const both = run();
  assert.ok(both.includes("# ブランチ運用") && both.includes("# Branch rules"));
  assert.ok(!run("--lang", "en").includes("# ブランチ運用"));
  run("--out", "out/m.md");
  assert.ok(readFileSync(path.join(repo, "out/m.md"), "utf8").startsWith("**English** | [日本語](m_ja.md)"));
  assert.ok(readFileSync(path.join(repo, "out/m_ja.md"), "utf8").startsWith("**日本語** | [English](m.md)"));
});

test("install は .gitignore に .worktree/ を追記し、再実行や既存の記載では重複させない", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "bmw-i-"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  const gi = path.join(repo, ".gitignore");
  writeFileSync(gi, "node_modules"); // 末尾改行なしの既存ファイル
  assert.match(install(repo), /\.gitignore: added/);
  assert.equal(readFileSync(gi, "utf8"), "node_modules\n.worktree/\n");
  assert.match(install(repo), /\.gitignore: kept/);
  assert.equal(readFileSync(gi, "utf8"), "node_modules\n.worktree/\n");
  // 別の書き方（先頭スラッシュ）で既に除外していれば追記しない
  writeFileSync(gi, "/.worktree\n");
  install(repo);
  assert.equal(readFileSync(gi, "utf8"), "/.worktree\n");
});

test("install は Claude Code と Codex それぞれの SKILL を配備し、更新で上書きする", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "bmw-i-"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  install(repo);
  const srcDir = path.join(path.dirname(BMW), "skills");
  const pairs = [
    [".claude/skills/bmw-workflow/SKILL.md", "claude/SKILL.md"],
    [".agents/skills/bmw-workflow/SKILL.md", "codex/SKILL.md"],
  ];
  for (const [dest, src] of pairs) {
    const file = path.join(repo, dest);
    assert.equal(readFileSync(file, "utf8"), readFileSync(path.join(srcDir, src), "utf8"));
    // 名前と説明の見出し（frontmatter）が無いと、クライアントに SKILL として認識されない
    assert.match(readFileSync(file, "utf8"), /^---\nname: bmw-workflow\ndescription: .+\n---\n/);
    writeFileSync(file, "old");
  }
  install(repo);
  for (const [dest] of pairs) assert.notEqual(readFileSync(path.join(repo, dest), "utf8"), "old");

  // 配備先の bmw.mjs からの install は、配布元が無いので SKILL に触れない
  writeFileSync(path.join(repo, pairs[0][0]), "kept");
  execFileSync("node", [path.join(repo, ".branch-manage-workflow/bmw.mjs"), "install", repo], { stdio: "pipe" });
  assert.equal(readFileSync(path.join(repo, pairs[0][0]), "utf8"), "kept");
});

test("install は finish の許可ルールを Claude Code の設定に追加し、再実行で重複させない", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "bmw-i-"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  install(repo);
  assert.match(install(repo), /settings\.json permissions: unchanged/);
  const conf = JSON.parse(readFileSync(path.join(repo, ".claude/settings.json"), "utf8"));
  assert.deepEqual(conf.permissions.allow, ["Bash(node .branch-manage-workflow/bmw.mjs finish:*)"]);
});

test("install の既定は oneflow の雛形で、develop の案内は出さない", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "bmw-i-"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  const r = spawnSync("node", [BMW, "install", repo], { encoding: "utf8" });
  assert.match(r.stdout, /created \(template: oneflow\)/);
  assert.doesNotMatch(r.stderr, /does not exist/);
  const conf = JSON.parse(readFileSync(path.join(repo, ".branch-manage-workflow/config.json"), "utf8"));
  assert.deepEqual(Object.keys(conf.branches), ["main", "feature/*"]);
});

test("install --template gitflow は、develop が無ければ作り方を案内する", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "bmw-i-"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  const r = spawnSync("node", [BMW, "install", repo, "--template", "gitflow"], { encoding: "utf8" });
  assert.match(r.stdout, /created \(template: gitflow\)/);
  assert.match(r.stderr, /branch develop does not exist/);
  const conf = JSON.parse(readFileSync(path.join(repo, ".branch-manage-workflow/config.json"), "utf8"));
  assert.deepEqual(Object.keys(conf.branches), ["main", "develop", "feature/*", "release/*", "hotfix/*"]);
  assert.match(install(repo, "--template", "oneflow"), /--template ignored/);
});

test("--no-allow-finish は許可ルールを追加せず、不明な引数は何も書き込まずに止める", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "bmw-i-"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  for (const bad of [["--template", "nope"], ["--template"], ["--typo"]]) assert.equal(spawnSync("node", [BMW, "install", repo, ...bad]).status, 1);
  assert.ok(!existsSync(path.join(repo, ".branch-manage-workflow")));
  assert.match(install(repo, "--no-allow-finish"), /permissions: skipped/);
  assert.equal(JSON.parse(readFileSync(path.join(repo, ".claude/settings.json"), "utf8")).permissions, undefined);
});

test("install --setup: 指定時だけ setup を書き、既存の config.json には無い場合だけ追記する", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "bmw-i-"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  const file = path.join(repo, ".branch-manage-workflow/config.json");
  const read = () => JSON.parse(readFileSync(file, "utf8"));
  install(repo);
  assert.ok(!("setup" in read()), "既定では書き込まない");

  const hand = '{\n  "branches": { "main": {} }\n}\n';
  writeFileSync(file, hand);
  assert.match(install(repo, "--setup", "npm"), /config\.json: added setup \(npm\)/);
  assert.equal(readFileSync(file, "utf8"), `{\n  "branches": { "main": {} },\n  "setup": ${JSON.stringify(SETUP_PRESETS.npm)}\n}\n`);
  assert.match(install(repo, "--setup", "pnpm"), /setup already exists/);
  assert.deepEqual(read().setup, SETUP_PRESETS.npm);

  const fresh = mkdtempSync(path.join(tmpdir(), "bmw-i-"));
  execFileSync("git", ["init", "-q", "-b", "main", fresh]);
  install(fresh, "--setup", "pnpm");
  assert.deepEqual(JSON.parse(readFileSync(path.join(fresh, ".branch-manage-workflow/config.json"), "utf8")).setup, ["pnpm --dir . install --frozen-lockfile"]);
  assert.throws(() => install(fresh, "--setup", "yarn"), /--setup must be one of npm, pnpm/);
});
