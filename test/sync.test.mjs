import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const BMW = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/bmw.mjs");
const git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// origin（bare）と、main / develop を持つ作業コピーを作る
function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), "bmw-s-"));
  const origin = path.join(dir, "origin.git");
  const repo = path.join(dir, "repo");
  git(dir, "init", "-q", "--bare", "-b", "main", origin);
  git(dir, "clone", "-q", origin, repo);
  execFileSync("node", [BMW, "install", repo], { stdio: "pipe" });
  writeFileSync(path.join(repo, ".branch-manage-workflow/config.json"), JSON.stringify({ bases: { develop: { mergesTo: "main", prefix: "dev/" }, main: { prefix: "fix/" } }, defaultBase: "develop" }));
  writeFileSync(path.join(repo, "a.txt"), "a\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "init");
  git(repo, "push", "-q", "origin", "HEAD:main", "HEAD:develop");
  return { repo, origin };
}
const commitOn = (repo, branch, file, text) => {
  git(repo, "checkout", "-q", "-B", branch, `origin/${branch}`);
  writeFileSync(path.join(repo, file), text);
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", `${file}`);
  git(repo, "push", "-q", "origin", branch);
};
const sync = (repo) => execFileSync("node", [path.join(repo, ".branch-manage-workflow/bmw.mjs"), "sync"], { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

test("sync: 競合がなければ子ブランチなしで merge コミットを push する", () => {
  const { repo, origin } = setup();
  commitOn(repo, "main", "m.txt", "m\n");
  commitOn(repo, "develop", "d.txt", "d\n");
  assert.match(sync(repo), /merged: main into develop/);
  const parents = git(origin, "log", "-1", "--format=%P", "develop").split(" ");
  assert.equal(parents.length, 2);
  assert.equal(git(origin, "rev-parse", "main"), parents[1]);
  assert.equal(git(origin, "branch", "--list").split("\n").length, 2); // main と develop のみ
  assert.match(sync(repo), /up to date/);
});

test("sync: 競合があれば sync/ ブランチの worktree に競合状態を残す", () => {
  const { repo, origin } = setup();
  commitOn(repo, "main", "a.txt", "main\n");
  commitOn(repo, "develop", "a.txt", "develop\n");
  const before = git(origin, "rev-parse", "develop");
  const out = sync(repo).trim();
  assert.ok(existsSync(out));
  assert.equal(git(origin, "rev-parse", "develop"), before); // develop は変わらない
  assert.equal(git(out, "diff", "--name-only", "--diff-filter=U"), "a.txt");
  assert.equal(git(out, "rev-parse", "--abbrev-ref", "HEAD"), "sync/main-to-develop");
  assert.equal(git(repo, "config", "branch.sync/main-to-develop.bmw-base"), "develop");
});
