// 未マージの作業ブランチに重ねる運用（start --on と、その finish）
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { TEMPLATES } from "../src/config.mjs";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/bmw.mjs");
const ID = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x" };

// gh の代役: PR の一覧を prs.json に持つ
const GH = `#!/usr/bin/env node
const fs = require("node:fs");
const file = __dirname + "/prs.json";
const prs = JSON.parse(fs.readFileSync(file, "utf8"));
const a = process.argv.slice(2);
const opt = (n) => (a.includes(n) ? a[a.indexOf(n) + 1] : undefined);
if (a[1] === "list") {
  const state = (opt("--state") ?? "open").toUpperCase();
  const hit = prs.filter((p) => p.headRefName === opt("--head") && (!opt("--base") || p.baseRefName === opt("--base")) && (state === "ALL" || p.state === state));
  console.log(opt("--jq") ? hit[0]?.url ?? "" : JSON.stringify(hit));
} else if (a[1] === "create") {
  const number = prs.length + 1;
  prs.push({ number, url: "https://example.invalid/pr/" + number, state: "OPEN", headRefName: opt("--head"), baseRefName: opt("--base") });
  console.log(prs.at(-1).url);
} else if (a[0] === "api" && opt("-X") === "PATCH") prs.find((p) => a[3] === "repos/{owner}/{repo}/pulls/" + p.number).baseRefName = opt("-f").replace(/^base=/, "");
else process.exit(1);
fs.writeFileSync(file, JSON.stringify(prs));
`;

function setup(config = TEMPLATES.oneflow) {
  const tmp = mkdtempSync(path.join(tmpdir(), "bmw-stack-"));
  const [origin, repo, bin] = ["origin.git", "repo", "bin"].map((n) => path.join(tmp, n));
  mkdirSync(bin);
  writeFileSync(path.join(bin, "package.json"), "{}");
  writeFileSync(path.join(bin, "gh"), GH, { mode: 0o755 });
  const prsFile = path.join(bin, "prs.json");
  writeFileSync(prsFile, "[]");
  const env = { ...process.env, ...ID, PATH: `${bin}:${process.env.PATH}` };
  const sh = (cwd, cmd) => execFileSync("sh", ["-c", cmd], { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  sh(tmp, "git init -q --bare -b main origin.git && git init -q -b main repo");
  sh(repo, `git remote add origin ${origin}`);
  execFileSync("node", [SRC, "install", repo], { stdio: "pipe" });
  writeFileSync(path.join(repo, ".branch-manage-workflow/config.json"), JSON.stringify(config));
  sh(repo, "git add -A && git commit -qm init && git push -q origin main");
  const bmw = (...a) => spawnSync("node", [path.join(repo, ".branch-manage-workflow/bmw.mjs"), ...a], { cwd: repo, encoding: "utf8", env });
  const prs = () => JSON.parse(readFileSync(prsFile, "utf8"));
  const start = (...a) => {
    const r = bmw("start", ...a);
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const commit = (dir, name, text = name) => {
    writeFileSync(path.join(dir, name), text);
    sh(dir, `git add -A && git commit -qm ${name}`);
  };
  const finish = (name) => {
    const r = bmw("finish", name);
    assert.equal(r.status, 0, r.stderr);
    return r;
  };
  // GitHub でのマージを再現する: main に反映し、PR をマージ済みにして、ブランチを消す
  const mergePr = (branch, { squash, keepBranch, retarget } = {}) => {
    const all = prs();
    const pr = all.find((p) => p.headRefName === branch && p.state === "OPEN");
    pr.headRefOid = sh(origin, `git rev-parse ${branch}`);
    const w = path.join(tmp, `m${pr.number}`);
    sh(tmp, `git clone -q -b ${pr.baseRefName} origin.git ${w}`);
    sh(w, squash ? `git merge -q --squash origin/${branch} && git commit -qm squash` : `git merge -q --no-ff -m merge origin/${branch}`);
    sh(w, `git push -q origin ${pr.baseRefName}`);
    sh(origin, `git update-ref refs/pull/${pr.number}/head ${pr.headRefOid}`);
    if (!keepBranch) sh(origin, `git branch -D ${branch}`);
    pr.state = "MERGED";
    if (retarget) for (const p of all) if (p.baseRefName === branch && p.state === "OPEN") p.baseRefName = pr.baseRefName;
    writeFileSync(prsFile, JSON.stringify(all));
  };
  // 土台 A と、その上の B を finish まで済ませる
  const stackAB = () => {
    commit(start("A"), "a.txt");
    finish("A");
    commit(start("B", "--on", "A"), "b.txt");
    return finish("B");
  };
  const record = (b) => spawnSync("git", ["config", "--get", `bmw-stack.${b}.base`], { cwd: repo, encoding: "utf8" }).stdout.trim();
  return { tmp, origin, repo, bmw, start, finish, commit, sh, prs, mergePr, stackAB, record };
}

test("start --on: 土台の最新から切り、finish は土台に向けた PR を作る", () => {
  const { origin, sh, prs, stackAB, record, bmw } = setup();
  stackAB();
  assert.deepEqual(prs().map((p) => [p.headRefName, p.baseRefName]), [["feature/A", "main"], ["feature/B", "feature/A"]]);
  assert.equal(sh(origin, "git rev-list --count feature/A..feature/B"), "1");
  assert.equal(record("feature/B"), "feature/A");
  // 続きの作業では PR が増えない
  assert.match(bmw("start", "B").stderr, /stacked on: feature\/A/);
  assert.equal(bmw("finish", "B").status, 0);
  assert.equal(prs().length, 2);
});

test("start --on: 使えない指定は、何も作らずに拒否する", () => {
  const { repo, bmw, start, finish, commit } = setup({ branches: { main: { protected: true }, "feature/*": { parent: "main" }, "release/*": { parent: "main", pr: "none" } } });
  const deny = (re, ...a) => {
    const r = bmw("start", ...a);
    assert.equal(r.status, 1);
    assert.match(r.stderr, re);
  };
  deny(/--on requires a branch/, "feature/B", "--on");
  deny(/not main/, "feature/B", "--on", "main");
  deny(/not feature\/B/, "feature/B", "--on", "feature/B");
  deny(/not release\/v1/, "feature/B", "--on", "release/v1");
  deny(/cannot be stacked/, "release/v2", "--on", "release/v1");
  deny(/origin has no feature\/A/, "feature/B", "--on", "feature/A");
  const a = start("feature/A");
  commit(a, "a.txt");
  finish("feature/A");
  commit(start("feature/A"), "a2.txt");
  deny(/1 unpushed commit/, "feature/B", "--on", "feature/A");
  assert.ok(!existsSync(path.join(repo, ".worktree/feature-B")));
  finish("feature/A");
  start("feature/C");
  deny(/already exists/, "feature/C", "--on", "feature/A");
});

test("土台がスカッシュマージされたら、載せ直すまで push せず、その後は宛先を main に変える", () => {
  const { origin, sh, bmw, start, finish, prs, mergePr, stackAB, record } = setup();
  stackAB();
  mergePr("feature/A", { squash: true });
  const before = sh(origin, "git rev-parse feature/B");
  const dir = start("B");
  const r = bmw("finish", "B");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /feature\/A was merged into main/);
  assert.equal(sh(origin, "git rev-parse feature/B"), before);
  sh(dir, r.stderr.match(/git rebase --onto \S+ \S+/)[0]);
  finish("B");
  assert.equal(sh(origin, "git log --format=%s main..feature/B"), "b.txt");
  assert.deepEqual(prs().map((p) => [p.headRefName, p.baseRefName]), [["feature/A", "main"], ["feature/B", "main"]]);
  assert.equal(record("feature/B"), "");
  assert.ok(!existsSync(dir));
});

test("土台が通常のマージなら載せ直しは不要で、GitHub が変更済みの宛先もそのまま使う", () => {
  for (const o of [{ keepBranch: true }, { retarget: true }]) {
    const { start, finish, prs, mergePr, stackAB } = setup();
    stackAB();
    mergePr("feature/A", o);
    start("B");
    finish("B");
    assert.deepEqual(prs().map((p) => p.baseRefName), ["main", "main"]);
  }
});

test("土台に足されたコミットを取り込んだ後にスカッシュマージされても、土台の分はすべて外す", () => {
  const { origin, sh, bmw, start, finish, commit, mergePr, stackAB } = setup();
  stackAB();
  commit(start("A"), "a2.txt");
  finish("A");
  const dir = start("B");
  sh(dir, "git fetch -q origin && git rebase -q origin/feature/A");
  mergePr("feature/A", { squash: true });
  const r = bmw("finish", "B");
  assert.equal(r.status, 1);
  sh(dir, r.stderr.match(/git rebase --onto \S+ \S+/)[0]);
  finish("B");
  assert.equal(sh(origin, "git log --format=%s main..feature/B"), "b.txt");
});

test("3段に重ねた場合、土台がマージされた先のブランチを新しい土台にする", () => {
  const { start, finish, commit, prs, mergePr, stackAB, record } = setup();
  stackAB();
  commit(start("C", "--on", "B"), "c.txt");
  finish("C");
  mergePr("feature/B");
  start("C");
  finish("C");
  assert.equal(prs()[2].baseRefName, "feature/A");
  assert.equal(record("feature/C"), "feature/A");
});

test("記録が無い端末では、既存の PR の宛先から土台を復元する", () => {
  const { repo, sh, start, finish, prs, stackAB, record } = setup();
  stackAB();
  sh(repo, "git config --remove-section bmw-stack.feature/B");
  start("B");
  finish("B");
  assert.equal(prs().length, 2);
  assert.equal(record("feature/B"), "feature/A");
});

test("載せ直しの push は、手元に無かったコミットを上書きしない", () => {
  const { tmp, origin, sh, bmw, start, mergePr, stackAB, commit } = setup();
  stackAB();
  mergePr("feature/A", { squash: true });
  const dir = start("B");
  sh(tmp, "git clone -q -b feature/B origin.git other");
  commit(path.join(tmp, "other"), "other.txt");
  sh(path.join(tmp, "other"), "git push -q origin feature/B");
  sh(dir, "git fetch -q origin");
  sh(dir, bmw("finish", "B").stderr.match(/git rebase --onto \S+ \S+/)[0]);
  assert.notEqual(bmw("finish", "B").status, 0);
  assert.equal(sh(origin, "git log -1 --format=%s feature/B"), "other.txt");
});

test("同じ名前を通常の start で作り直すと、以前の土台の記録は残らない", () => {
  const { origin, sh, start, stackAB, record } = setup();
  stackAB();
  sh(origin, "git branch -D feature/B");
  start("B");
  assert.equal(record("feature/B"), "");
});

test("cgflow: 同じ ID のブランチにだけ重ねられる", () => {
  const { bmw, start, finish, commit, prs } = setup(TEMPLATES.cgflow);
  start("develop/1");
  start("develop/2");
  commit(start("feature/1/a"), "a.txt");
  finish("feature/1/a");
  assert.match(bmw("start", "feature/2/b", "--on", "feature/1/a").stderr, /different parents/);
  commit(start("feature/1/b", "--on", "feature/1/a"), "b.txt");
  finish("feature/1/b");
  assert.deepEqual(prs().map((p) => p.baseRefName), ["develop/1", "feature/1/a"]);
});
