import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { TEMPLATES } from "../src/config.mjs";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/bmw.mjs");
const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x" };

// origin（bare）と作業コピーを作り、bmw を配備して設定を書く
function setup(config) {
  const tmp = mkdtempSync(path.join(tmpdir(), "bmw-l-"));
  const origin = path.join(tmp, "origin.git");
  const repo = path.join(tmp, "repo");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  git(repo, "remote", "add", "origin", origin);
  execFileSync("node", [SRC, "install", repo], { stdio: "pipe" });
  writeFileSync(path.join(repo, ".branch-manage-workflow/config.json"), JSON.stringify(config));
  writeFileSync(path.join(repo, ".gitignore"), ".worktree/\n");
  execFileSync("sh", ["-c", "git add -A && git commit -qm init && git push -q origin main"], { cwd: repo, env: GIT_ENV });
  const bmw = (...a) => spawnSync("node", [path.join(repo, ".branch-manage-workflow/bmw.mjs"), ...a], { cwd: repo, encoding: "utf8", env: GIT_ENV });
  return { repo, origin, bmw };
}
const CONFIG = {
  default: "dev/*",
  branches: { main: { protected: true }, "dev/*": { parent: "main" }, "release/*": { parent: "main", pr: "none" } },
};

test("start: 新規作成 → 再開、finish: 直接コミット型は PR なしで push して worktree だけ片付ける", () => {
  const { repo, origin, bmw } = setup(CONFIG);
  const r1 = bmw("start", "release/v0.1");
  assert.equal(r1.status, 0, r1.stderr);
  assert.match(r1.stderr, /created: release\/v0\.1 \(from main\)/);
  const dir = r1.stdout.trim();
  assert.equal(dir, path.join(repo, ".worktree/release-v0.1"));

  // 直接コミットして finish（PR なし）
  writeFileSync(path.join(dir, "a.txt"), "a");
  execFileSync("sh", ["-c", "git add -A && git commit -qm a"], { cwd: dir, env: GIT_ENV });
  const f = bmw("finish", "release/v0.1");
  assert.equal(f.status, 0, f.stderr);
  assert.match(f.stderr, /pushed: release\/v0\.1 \(no PR\)/);
  assert.ok(!existsSync(dir), "worktree は片付く");
  assert.equal(git(repo, "branch", "--list", "release/v0.1"), ""); // ローカルブランチも消える
  assert.match(git(origin, "branch", "--list", "release/v0.1"), /release\/v0\.1/); // push 済み

  // 再実行すると既存のブランチを開き直す
  const r2 = bmw("start", "release/v0.1");
  assert.equal(r2.status, 0, r2.stderr);
  assert.match(r2.stderr, /resumed: release\/v0\.1/);
  assert.ok(existsSync(path.join(r2.stdout.trim(), "a.txt")));
});

test("start: 短縮名は default のパターンになる。ローカルに無くリモートにあれば取得して再開", () => {
  const { repo, bmw } = setup(CONFIG);
  const r = bmw("start", "foo");
  assert.match(r.stderr, /created: dev\/foo/);
  const dir = r.stdout.trim();
  writeFileSync(path.join(dir, "b.txt"), "b");
  execFileSync("sh", ["-c", "git add -A && git commit -qm b && git push -q -u origin dev/foo"], { cwd: dir, env: GIT_ENV });
  git(repo, "worktree", "remove", "--force", dir);
  git(repo, "branch", "-D", "dev/foo");
  const r2 = bmw("start", "dev/foo");
  assert.match(r2.stderr, /resumed: dev\/foo/);
  assert.ok(existsSync(path.join(r2.stdout.trim(), "b.txt")));
});

test("start: すでに開いているブランチは新しい worktree を作らずそのパスを返す", () => {
  const { repo, bmw } = setup(CONFIG);
  const dir = bmw("start", "foo").stdout.trim();
  const r = bmw("start", "foo");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), dir);
  assert.match(r.stderr, /already checked out/);
  assert.ok(repo);
});

test("start: 保護ブランチ・該当しない名前・廃止オプションは拒否", () => {
  const { bmw } = setup(CONFIG);
  assert.match(bmw("start", "main").stderr, /protected/);
  assert.match(bmw("start", "feature/x").stderr, /matches no entry/);
  assert.match(bmw("start", "foo", "--base", "main").stderr, /--base was removed/);
  assert.notEqual(bmw("start", "main").status, 0);
});

test("finish: 保護ブランチ・PR 必須への --no-pr・PR なしへの --pr は拒否", () => {
  const { repo, bmw } = setup(CONFIG);
  assert.match(bmw("finish").stderr, /protected/); // main 上
  const dev = bmw("start", "foo").stdout.trim();
  const rel = bmw("start", "release/v1").stdout.trim();
  const at = (cwd, ...a) => spawnSync("node", [path.join(repo, ".branch-manage-workflow/bmw.mjs"), "finish", ...a], { cwd, encoding: "utf8", env: GIT_ENV });
  assert.match(at(dev, "--no-pr").stderr, /requires a PR/);
  assert.match(at(rel, "--pr").stderr, /does not create PRs/);
});

test("start: リモートに無ければ親の最新から作り直す（残骸のローカルは消す）", () => {
  const { repo, bmw } = setup(CONFIG);
  git(repo, "branch", "dev/stale", "main"); // 親と同じ位置の残骸
  const r = bmw("start", "stale");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /created: dev\/stale \(from main\)/);
});

test("start: リモートに無く、ローカルに独自コミットがあればエラー", () => {
  const { repo, bmw } = setup(CONFIG);
  const dir = bmw("start", "foo").stdout.trim();
  writeFileSync(path.join(dir, "c.txt"), "c");
  execFileSync("sh", ["-c", "git add -A && git commit -qm c"], { cwd: dir, env: GIT_ENV });
  git(repo, "worktree", "remove", "--force", dir);
  const r = bmw("start", "foo");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /not in main/);
  assert.match(git(repo, "branch", "--list", "dev/foo"), /dev\/foo/); // 消されていない
});

test("start: origin に繋がらないときは作り直さずエラー", () => {
  const { repo, bmw } = setup(CONFIG);
  git(repo, "remote", "set-url", "origin", path.join(repo, "no-such-origin"));
  const r = bmw("start", "foo");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /cannot reach origin/);
});

test("finish: .worktree 外で開いている枝はブランチも残す", () => {
  const { repo, bmw } = setup(CONFIG);
  git(repo, "checkout", "-q", "-b", "release/v9");
  const f = bmw("finish");
  assert.equal(f.status, 0, f.stderr);
  assert.match(f.stderr, /kept/);
  assert.match(git(repo, "branch", "--list", "release/v9"), /release\/v9/);
});

// 別のマシンを模して、origin の枝に直接コミットを足す
function pushFromElsewhere(origin, branch, file) {
  const other = mkdtempSync(path.join(tmpdir(), "bmw-o-"));
  execFileSync("git", ["clone", "-q", "-b", branch, origin, other], { env: GIT_ENV });
  writeFileSync(path.join(other, file), file);
  execFileSync("sh", ["-c", `git add -A && git commit -qm ${file} && git push -q origin ${branch}`], { cwd: other, env: GIT_ENV });
}

test("start: 開いている作業場所は、リモートが先行していればその位置まで進める", () => {
  const { origin, bmw } = setup(CONFIG);
  const dir = bmw("start", "foo").stdout.trim();
  execFileSync("git", ["push", "-q", "-u", "origin", "dev/foo"], { cwd: dir, env: GIT_ENV });
  pushFromElsewhere(origin, "dev/foo", "remote.txt");
  const r = bmw("start", "foo");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /fast-forwarded/);
  assert.ok(existsSync(path.join(dir, "remote.txt")));
});

test("start: 開いている作業場所で、ローカルとリモートが分岐していればエラー", () => {
  const { origin, bmw } = setup(CONFIG);
  const dir = bmw("start", "foo").stdout.trim();
  execFileSync("git", ["push", "-q", "-u", "origin", "dev/foo"], { cwd: dir, env: GIT_ENV });
  pushFromElsewhere(origin, "dev/foo", "remote.txt");
  writeFileSync(path.join(dir, "local.txt"), "l");
  execFileSync("sh", ["-c", "git add -A && git commit -qm l"], { cwd: dir, env: GIT_ENV });
  const r = bmw("start", "foo");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /diverged/);
  assert.ok(!existsSync(path.join(dir, "remote.txt")));
});

test("finish: target の宛先ごとに PR を作り、既にある PR は作り直さず、差分の無い宛先は飛ばす", () => {
  const { repo, bmw } = setup({ branches: { main: { protected: true }, develop: { parent: "main", protected: true }, "release/*": { parent: "develop", target: ["main", "develop"] } } });
  git(repo, "push", "-q", "origin", "main:develop");
  git(repo, "branch", "develop", "main");
  // gh の代役: 呼び出しを記録し、pr create した宛先は以後 pr list で返す
  const bin = mkdtempSync(path.join(tmpdir(), "bmw-gh-"));
  const log = path.join(bin, "gh.log");
  writeFileSync(path.join(bin, "gh"), `#!/bin/sh
echo "$*" >> "${log}"
[ "$1" = --version ] && exit 0
if [ "$2" = create ]; then touch "${bin}/pr-$4"; echo "https://example.invalid/pr/$4"; fi
if [ "$2" = list ] && [ -f "${bin}/pr-$6" ]; then echo "https://example.invalid/pr/$6"; fi
exit 0
`, { mode: 0o755 });
  const finish = () => spawnSync("node", [path.join(repo, ".branch-manage-workflow/bmw.mjs"), "finish", "release/v1"], { cwd: repo, encoding: "utf8", env: { ...GIT_ENV, PATH: `${bin}:${process.env.PATH}` } });
  const commit = (dir, name) => {
    writeFileSync(path.join(dir, name), name);
    execFileSync("sh", ["-c", `git add ${name} && git commit -qm ${name}`], { cwd: dir, env: GIT_ENV });
  };
  const creates = () => readFileSync(log, "utf8").split("\n").filter((l) => l.startsWith("pr create"));

  // コミットが無ければ、どちらの宛先にも PR を作らない
  bmw("start", "release/v1");
  const r0 = finish();
  assert.equal(r0.status, 0, r0.stderr);
  assert.match(r0.stderr, /skipped: no commits to merge into main/);
  assert.equal(creates().length, 0);

  const dir = bmw("start", "release/v1").stdout.trim();
  commit(dir, "a.txt");
  const r1 = finish();
  assert.equal(r1.status, 0, r1.stderr);
  assert.equal(r1.stdout.trim(), "https://example.invalid/pr/main\nhttps://example.invalid/pr/develop");
  assert.equal(creates().length, 2);
  assert.ok(!existsSync(dir));

  // 追加のコミットは push で既存の PR に反映され、PR は増えない
  commit(bmw("start", "release/v1").stdout.trim(), "b.txt");
  const r2 = finish();
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(r2.stdout.trim(), r1.stdout.trim());
  assert.equal(creates().length, 2);
});

test("cgflow: develop/<ID> は作成と同時に push し、feature/<ID>/* はそこから切ってそこへ PR を作る", () => {
  const { repo, origin, bmw } = setup(TEMPLATES.cgflow);
  const bin = mkdtempSync(path.join(tmpdir(), "bmw-gh-"));
  const log = path.join(bin, "gh.log");
  writeFileSync(path.join(bin, "gh"), `#!/bin/sh\necho "$*" >> "${log}"\n[ "$2" = create ] && echo "https://example.invalid/pr/$4"\nexit 0\n`, { mode: 0o755 });
  const finish = (b) => spawnSync("node", [path.join(repo, ".branch-manage-workflow/bmw.mjs"), "finish", b], { cwd: repo, encoding: "utf8", env: { ...GIT_ENV, PATH: `${bin}:${process.env.PATH}` } });

  assert.match(bmw("start", "feature/api").stderr, /name it feature\/<id>\/<name>/);
  assert.match(bmw("start", "feature/001/api").stderr, /start develop\/001 or hotfix\/001 first/);
  const d = bmw("start", "develop/001");
  assert.equal(d.status, 0, d.stderr);
  assert.ok(git(origin, "branch", "--list", "develop/001"));

  const f = bmw("start", "feature/001/api");
  assert.match(f.stderr, /created: feature\/001\/api \(from develop\/001\)/);
  const dir = f.stdout.trim();
  writeFileSync(path.join(dir, "a.txt"), "a");
  execFileSync("sh", ["-c", "git add a.txt && git commit -qm a"], { cwd: dir, env: GIT_ENV });
  const r = finish("feature/001/api");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "https://example.invalid/pr/develop/001");

  // 保護されたパターンも finish できる。取り込むコミットが無いうちは PR を作らない
  const r2 = finish("develop/001");
  assert.equal(r2.status, 0, r2.stderr);
  assert.match(r2.stderr, /skipped: no commits to merge into main/);

  bmw("start", "hotfix/001");
  assert.match(bmw("start", "feature/001/other").stderr, /ambiguous parent/);
});

test("cgflow: 親の ID は数字以外や \"/\" を含む文字列でもよい", () => {
  const { bmw } = setup(TEMPLATES.cgflow);
  assert.equal(bmw("start", "develop/blog/admin").status, 0);
  const r = bmw("start", "feature/blog/admin/api");
  assert.match(r.stderr, /created: feature\/blog\/admin\/api \(from develop\/blog\/admin\)/);
});

// 固定名のブランチ: develop は保護なし、stable は保護あり、orphan は親なし
const FIXED = {
  default: "feature/*",
  branches: { main: { protected: true }, develop: { parent: "main" }, stable: { parent: "main", protected: true }, orphan: {}, "feature/*": { parent: "develop" } },
};
const head = (cwd, ref) => git(cwd, "rev-parse", ref);

test("start: リモートに無い固定名は親の最新から作り、すぐに push する", () => {
  const { origin, bmw } = setup(FIXED);
  pushFromElsewhere(origin, "main", "newer.txt"); // 手元より先行した親
  const r = bmw("start", "develop");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /created: develop \(from main\)/);
  assert.ok(existsSync(path.join(r.stdout.trim(), "newer.txt")));
  assert.equal(head(origin, "develop"), head(origin, "main"));
});

test("start: 保護された固定名がリモートに無ければ、作業場所を作らず親から push する。あれば拒否", () => {
  const { repo, origin, bmw } = setup(FIXED);
  pushFromElsewhere(origin, "main", "newer.txt");
  git(repo, "checkout", "-q", "-b", "stable"); // 元の作業コピーで開いていても作り直せる
  const r = bmw("start", "stable");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /created: stable \(from main; pushed, protected: no worktree\)/);
  assert.equal(r.stdout, "");
  assert.equal(head(origin, "stable"), head(origin, "main"));
  assert.ok(!existsSync(path.join(repo, ".worktree/stable")));

  const again = bmw("start", "stable");
  assert.notEqual(again.status, 0);
  assert.match(again.stderr, /stable is protected/);
});

test("start: 固定名のローカルに親に無いコミットがあれば、作らず消さずにエラー", () => {
  const { repo, origin, bmw } = setup(FIXED);
  for (const b of ["develop", "stable"]) {
    git(repo, "checkout", "-q", "-b", b, "main");
    execFileSync("git", ["commit", "-q", "--allow-empty", "-m", b], { cwd: repo, env: GIT_ENV });
    git(repo, "checkout", "-q", "main");
    const before = head(repo, b);
    const r = bmw("start", b);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /has 1 commit\(s\) not in main/);
    assert.equal(head(repo, b), before);
    assert.equal(git(origin, "branch", "--list", b), "");
  }
});

test("start: 固定名の親がリモートに無ければ、手元の古い親からは作らない", () => {
  const { origin, bmw } = setup({ branches: { main: { protected: true }, base: { parent: "main" }, develop: { parent: "base" }, stable: { parent: "base", protected: true } } });
  for (const b of ["develop", "stable"]) {
    const r = bmw("start", b);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /failed to fetch origin\/base/);
    assert.equal(git(origin, "branch", "--list", b), "");
  }
});

test("start: 親の設定が無い固定名は作れない", () => {
  const { bmw } = setup(FIXED);
  assert.match(bmw("start", "orphan").stderr, /no parent in config\.json/);
});

test("start: 新しい作業フォルダで setup を順に実行し、開き直しでは実行しない", () => {
  const { repo, bmw } = setup({ ...CONFIG, setup: ["echo one >> log.txt", "echo two >> log.txt"] });
  const r = bmw("start", "dev/a");
  assert.equal(r.status, 0, r.stderr);
  const dir = r.stdout.trim(); // 最終出力はパスのまま
  assert.equal(dir, path.join(repo, ".worktree/dev-a"));
  assert.equal(readFileSync(path.join(dir, "log.txt"), "utf8"), "one\ntwo\n");
  assert.equal(bmw("start", "dev/a").status, 0);
  assert.equal(readFileSync(path.join(dir, "log.txt"), "utf8"), "one\ntwo\n");
});

test("start: setup が失敗しても作業フォルダとパスは残り、後続は実行しない", () => {
  const { repo, bmw } = setup({ ...CONFIG, setup: ["echo boom >&2; exit 3", "echo two > log.txt"] });
  const r = bmw("start", "dev/a");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), path.join(repo, ".worktree/dev-a"));
  assert.match(r.stderr, /boom[\s\S]*warning: setup failed \(exit 3\)/);
  assert.ok(!existsSync(path.join(r.stdout.trim(), "log.txt")));
});

test("start: 管理対象外のコピーは、仮想環境を除き、相対リンクを保つ", () => {
  const { repo, bmw } = setup(CONFIG);
  writeFileSync(path.join(repo, ".git/info/exclude"), "cache/\n.venv/\n");
  execFileSync("sh", ["-c", "mkdir -p cache/bin cache/env .venv && echo x > cache/x && ln -s ../x cache/bin/x && touch cache/env/pyvenv.cfg .venv/pyvenv.cfg"], { cwd: repo });
  const r = bmw("start", "dev/a");
  assert.equal(r.status, 0, r.stderr);
  const dir = r.stdout.trim();
  assert.equal(readlinkSync(path.join(dir, "cache/bin/x")), "../x");
  assert.ok(!existsSync(path.join(dir, ".venv")));
  assert.ok(!existsSync(path.join(dir, "cache/env")));
  assert.doesNotMatch(r.stderr, /\.venv/);
});

// サブモジュール sub を持つ作業場所を用意する
function setupSubmodule() {
  const ctx = setup(CONFIG);
  const lib = mkdtempSync(path.join(tmpdir(), "bmw-s-"));
  execFileSync("git", ["init", "-q", "-b", "main", lib]);
  execFileSync("git", ["commit", "-q", "--allow-empty", "-m", "a"], { cwd: lib, env: GIT_ENV });
  execFileSync("git", ["-c", "protocol.file.allow=always", "submodule", "add", "-q", lib, "sub"], { cwd: ctx.repo, stdio: "pipe" });
  execFileSync("sh", ["-c", "git commit -qm sub && git push -q origin main"], { cwd: ctx.repo, env: GIT_ENV });
  const dir = ctx.bmw("start", "release/v1").stdout.trim();
  execFileSync("git", ["-c", "protocol.file.allow=always", "submodule", "update", "-q", "--init"], { cwd: dir, stdio: "pipe" });
  const sh = (cwd, cmd) => execFileSync("sh", ["-c", cmd], { cwd, env: GIT_ENV, stdio: "pipe" });
  return { ...ctx, dir, sub: path.join(dir, "sub"), sh };
}

test("finish: サブモジュールを初期化した worktree も片付ける", () => {
  const { repo, dir, bmw } = setupSubmodule();
  const f = bmw("finish", "release/v1");
  assert.equal(f.status, 0, f.stderr);
  assert.ok(!existsSync(dir));
  assert.equal(git(repo, "branch", "--list", "release/v1"), "");
});

test("finish: サブモジュールの未コミットの変更・未追跡ファイルがあれば残す", () => {
  const { dir, sub, bmw } = setupSubmodule();
  writeFileSync(path.join(sub, "new.txt"), "x");
  const f = bmw("finish", "release/v1");
  assert.notEqual(f.status, 0);
  assert.match(f.stderr, /uncommitted changes/);
  assert.ok(existsSync(path.join(dir, "sub/new.txt")));
});

test("finish: push の途中で作られた未追跡ファイルがあれば、--force せず理由を出して残す", () => {
  const { repo, dir, sub, bmw } = setupSubmodule();
  writeFileSync(path.join(repo, ".git/hooks/pre-push"), `#!/bin/sh\ntouch "${sub}/made-by-hook"\n`, { mode: 0o755 });
  const f = bmw("finish", "release/v1");
  assert.equal(f.status, 1);
  assert.match(f.stderr, /worktree is kept[^]*untracked files/);
  assert.doesNotMatch(f.stderr, /\n\s+at /); // スタックトレースを出さない
  assert.ok(existsSync(path.join(dir, "sub/made-by-hook")));
});

for (const [label, make, reason] of [
  ["push していないコミット", "git commit -q --allow-empty -m b && cd .. && git commit -qam b", /1 unpushed commit/],
  ["push していないローカルブランチ", "git checkout -q -b work && git commit -q --allow-empty -m b && git checkout -q --detach HEAD~1", /1 unpushed commit/],
  ["stash", "echo x > f && git stash push -q -u", /stash in submodule/],
  ["deinit 後に残るコミット", "git checkout -q -b work && git commit -q --allow-empty -m b && cd .. && git submodule deinit -q -f sub", /1 unpushed commit/],
]) {
  test(`finish: サブモジュールに${label}があれば残す`, () => {
    const { repo, dir, sub, sh, bmw } = setupSubmodule();
    sh(sub, make);
    const f = bmw("finish", "release/v1");
    assert.equal(f.status, 1, f.stderr);
    assert.match(f.stderr, reason);
    assert.ok(existsSync(dir));
    assert.match(git(repo, "branch", "--list", "release/v1"), /release\/v1/);
  });
}

test("finish: リモートのタグだけが指すコミットに固定したサブモジュールは片付ける", () => {
  const { dir, sub, sh, bmw } = setupSubmodule();
  const lib = git(sub, "remote", "get-url", "origin");
  sh(lib, "git checkout -q --detach && git commit -q --allow-empty -m t && git tag v1 && git checkout -q main");
  sh(sub, "git fetch -q origin tag v1 && git checkout -q v1 && cd .. && git commit -qam pin");
  const f = bmw("finish", "release/v1");
  assert.equal(f.status, 0, f.stderr);
  assert.ok(!existsSync(dir));
});

test("hook: 使い捨てリポジトリの操作は通し、本リポジトリと同じ origin の複製は拒否する", () => {
  const { repo, origin } = setup(CONFIG);
  const hook = (command, cwd = repo) => spawnSync("node", [path.join(repo, ".branch-manage-workflow/bmw.mjs"), "hook"], { input: JSON.stringify({ cwd, tool_input: { command } }), encoding: "utf8", env: GIT_ENV }).stdout;
  const other = mkdtempSync(path.join(tmpdir(), "bmw-x-"));
  execFileSync("git", ["init", "-q", "-b", "main", other]);
  assert.equal(hook('D=$(mktemp -d); cd "$D"; git init -q app && cd app && git worktree add -q -b b1 ../w'), "");
  assert.equal(hook(`D=$(mktemp -d ${other}/sub.XXXX); cd $D; git init -q app && cd app; git worktree add -q ../w1 -b b1`), "");
  assert.match(hook("D=$(mktemp -d .worktree/sub.XXXX); cd $D && git commit -m x"), /deny/);
  assert.equal(hook(`cd ${other} && git commit -m x`), "");
  assert.equal(hook("git commit -m x", other), "");
  assert.match(hook("git commit -m x"), /deny/);
  const clone = path.join(mkdtempSync(path.join(tmpdir(), "bmw-c-")), "c");
  execFileSync("git", ["clone", "-q", origin, clone]);
  assert.match(hook(`cd ${clone} && git push origin main`), /deny/);
  assert.match(hook(`cd ${other} && git push ${origin} HEAD:main`), /deny/);
});

test("hook: 行き先の作業フォルダや元のフォルダのブランチで判定する", () => {
  const { repo, bmw } = setup(CONFIG);
  const dir = bmw("start", "foo").stdout.trim();
  const hook = (command, cwd) => spawnSync("node", [path.join(repo, ".branch-manage-workflow/bmw.mjs"), "hook"], { input: JSON.stringify({ cwd, tool_input: { command } }), encoding: "utf8", env: GIT_ENV }).stdout;
  assert.equal(hook(`cd ${dir} && git commit -m x`, repo), "");
  assert.equal(hook(`git -C ${dir} commit -m x`, repo), "");
  assert.match(hook(`cd ${repo} && git commit -m x`, dir), /protected branch main/);
  assert.match(hook(`git -C ${repo} commit -m x`, dir), /protected branch main/);
});

// 保護ブランチの main（開いている）と develop（開いていない）を手元に持つ構成
function setupSync() {
  const env = setup({ default: "dev/*", branches: { main: { protected: true }, develop: { parent: "main", protected: true }, "dev/*": { parent: "develop", pr: "none" } } });
  git(env.repo, "branch", "develop");
  git(env.repo, "push", "-q", "origin", "develop");
  const same = (b) => git(env.repo, "rev-parse", b) === git(env.origin, "rev-parse", b);
  return { ...env, same };
}

test("finish: 片付けた後に、手元の保護ブランチを開いているものも含めて最新にする", () => {
  const { repo, origin, bmw, same } = setupSync();
  const dir = bmw("start", "foo").stdout.trim();
  pushFromElsewhere(origin, "main", "m.txt");
  pushFromElsewhere(origin, "develop", "d.txt");
  writeFileSync(path.join(repo, "memo.txt"), "編集中"); // 衝突しない手元のファイルは妨げにならず、残る
  // 作業フォルダの中から実行しても、削除後の処理が動くこと
  const f = spawnSync("node", [path.join(repo, ".branch-manage-workflow/bmw.mjs"), "finish"], { cwd: dir, encoding: "utf8", env: GIT_ENV });
  assert.equal(f.status, 0, f.stderr);
  assert.match(f.stderr, /done: worktree and local branch removed[\s\S]*updated: local develop[\s\S]*updated: local main/);
  assert.ok(!existsSync(dir));
  assert.ok(same("main") && same("develop"));
  assert.ok(existsSync(path.join(repo, "m.txt")) && existsSync(path.join(repo, "memo.txt")));
  assert.equal(git(repo, "status", "--porcelain"), "?? memo.txt");
});

test("start: 手元の保護ブランチを最新にし、最終行は作業フォルダのパスのまま", () => {
  const { repo, origin, bmw, same } = setupSync();
  pushFromElsewhere(origin, "main", "m.txt");
  pushFromElsewhere(origin, "develop", "d.txt");
  const r = bmw("start", "foo");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), path.join(repo, ".worktree/dev-foo"));
  assert.ok(same("main") && same("develop"));
  assert.doesNotMatch(bmw("start", "foo").stderr, /updated:|warning:/); // 最新なら何も言わない
});

test("finish: 進められない保護ブランチは変更せず、警告だけ出して成功する", () => {
  const { repo, origin, bmw } = setupSync();
  bmw("start", "foo");
  pushFromElsewhere(origin, "main", "m.txt");
  pushFromElsewhere(origin, "develop", "d.txt");
  writeFileSync(path.join(repo, "m.txt"), "編集中"); // main の更新と衝突する
  const own = git(repo, "-c", "user.name=t", "-c", "user.email=t@x", "commit-tree", "-p", "develop", "-m", "own", "develop^{tree}");
  git(repo, "branch", "-f", "develop", own); // develop に手元だけのコミット
  const main = git(repo, "rev-parse", "main");
  const f = bmw("finish", "foo");
  assert.equal(f.status, 0, f.stderr);
  assert.match(f.stderr, /warning: local develop not updated: it has commits not in origin\/develop/);
  assert.match(f.stderr, /warning: local main not updated: [\s\S]*m\.txt/);
  assert.equal(git(repo, "rev-parse", "main"), main);
  assert.equal(git(repo, "rev-parse", "develop"), own);
  assert.equal(readFileSync(path.join(repo, "m.txt"), "utf8"), "編集中");
});

test("finish: リモートに無い保護ブランチが手元にあっても、他のブランチは最新にする", () => {
  const { origin, bmw, same } = setupSync();
  bmw("start", "foo");
  git(origin, "branch", "-D", "develop");
  pushFromElsewhere(origin, "main", "m.txt");
  const f = bmw("finish", "foo");
  assert.equal(f.status, 0, f.stderr);
  assert.ok(same("main"));
  assert.doesNotMatch(f.stderr, /warning:/);
});
