import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const BMW = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/bmw.mjs");
const install = (repo) => execFileSync("node", [BMW, "install", repo], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

test("install でマニュアルが生成され、再実行で設定の変更が反映される", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "bmw-i-"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  const out = install(repo);
  const manualFile = path.join(repo, "docs/BRANCHES.md");
  assert.match(out, /docs\/BRANCHES\.md: generated/);
  assert.match(readFileSync(manualFile, "utf8"), /\| `dev\/\*`（start の既定） \| - \| いいえ \| `main` \|/);

  // 設定を変えて更新（再 install）すると、マニュアルも更新される。config.json は上書きされない
  const cfg = path.join(repo, ".branch-manage-workflow/config.json");
  writeFileSync(cfg, JSON.stringify({ branches: { main: { protected: true }, develop: { role: "統合", parent: "main", protected: true }, "dev/*": { parent: "develop" } }, default: "dev/*" }));
  install(repo);
  const m = readFileSync(manualFile, "utf8");
  assert.match(m, /\| `develop` \| 統合 \| はい \| `main` \|/);
  assert.match(m, /\| `dev\/\*`（start の既定） \| - \| いいえ \| `develop` \|/);
  assert.match(readFileSync(cfg, "utf8"), /develop/);
});

test("設定が不正でも install は止まらず、マニュアル生成だけ skipped になる", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "bmw-i-"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  install(repo);
  writeFileSync(path.join(repo, ".branch-manage-workflow/config.json"), "{ broken");
  const out = install(repo);
  assert.match(out, /BRANCHES\.md: skipped/);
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
  writeFileSync(cfg, JSON.stringify({ branches: { main: {} }, manualFile: "../out.md" }));
  assert.match(install(repo), /skipped \(config: manualFile/);
  assert.ok(!existsSync(path.join(repo, "../out.md")));
});
