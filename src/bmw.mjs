#!/usr/bin/env node
// branch-manage-workflow 最小CLI: start / finish / resume / sync / hook / install / manual
// 出力はエージェントが読むためトークン効率の良い英語で統一する
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { denyMessage, judge } from "./guard.mjs";
import { INITIAL_CONFIG, loadConfig } from "./config.mjs";
import { addHook } from "./install.mjs";
import { manual } from "./manual.mjs";

const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], ...opts }).trim();
const die = (msg) => {
  console.error(`error: ${msg}`);
  process.exit(1);
};

// 元の作業コピー（メインworktree）のルート
const gitRoot = () => path.resolve(run("git", ["rev-parse", "--git-common-dir"]), "..");
const wtDir = (name) => path.join(gitRoot(), ".worktree", name);
const SELF = fileURLToPath(import.meta.url);
const DIR = ".branch-manage-workflow"; // 導入先リポジトリ内の配備ディレクトリ
const SCRIPTS = ["bmw.mjs", "guard.mjs", "install.mjs", "config.mjs", "manual.mjs"];

// 設定は配備ディレクトリ（このスクリプトの隣）の config.json。不正なら理由を出して終了
let cfg;
try {
  cfg = loadConfig(path.dirname(SELF));
} catch (e) {
  die(e.message);
}
const prefixOf = (base) => cfg.baseInfo[base].prefix; // 起点ごとの作業ブランチ接頭辞
// 作業ブランチから起点を決める: start 時の記録を優先し、なければ接頭辞が一致する起点
const baseOfBranch = (branch, cwd) => {
  const rec = recordedBase(branch, cwd);
  return rec || cfg.bases.find((b) => branch.startsWith(prefixOf(b))) || "";
};

// --base <branch> を引数から取り出す
function takeBase(args) {
  const i = args.indexOf("--base");
  if (i < 0) return [args, undefined];
  const base = args[i + 1];
  if (!base) die("--base requires a branch name");
  return [args.filter((_, j) => j !== i && j !== i + 1), base];
}
// 作業ブランチの起点は start 時に git config へ記録する（worktree 間で共有される）
const baseKey = (branch) => `branch.${branch}.bmw-base`;
const recordedBase = (branch, cwd) => {
  try {
    return run("git", ["config", "--get", baseKey(branch)], { cwd, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
};

// 元の作業コピーの Git 無視ファイルを worktree へコピーする（.env 等を使えるようにする）
const SKIP = new Set([".worktree", "node_modules", ".git"]); // 再帰コピーや巨大ディレクトリを避ける
function copyIgnored(dest) {
  const root = gitRoot();
  const list = run("git", ["ls-files", "-o", "-i", "--exclude-standard", "--directory"], { cwd: root })
    .split("\n")
    .filter(Boolean)
    .map((p) => p.replace(/\/$/, ""));
  const copied = [];
  for (const rel of list) {
    if (SKIP.has(rel.split("/")[0])) continue;
    const to = path.join(dest, rel);
    if (existsSync(to)) continue; // 追跡ファイルとの衝突は上書きしない
    const from = path.join(root, rel);
    if (lstatSync(from).isSymbolicLink()) continue; // シンボリックリンクは対象外
    cpSync(from, to, { recursive: true, filter: (src) => !SKIP.has(path.basename(src)) });
    copied.push(rel);
  }
  return copied;
}

function start(args) {
  const root = gitRoot();
  const [[name], opt] = takeBase(args);
  const BASE = opt ?? cfg.defaultBase;
  if (!name) die("usage: bmw start <name> [--base <branch>]");
  if (!cfg.bases.includes(BASE)) die(`base "${BASE}" is not configured (bases: ${cfg.bases.join(", ")})`);
  const branch = prefixOf(BASE) + name;
  const dir = wtDir(name);
  if (existsSync(dir)) die(`already exists: ${dir}`);
  // 分岐元は origin/BASE（なければローカルBASE）
  let from = BASE;
  try {
    run("git", ["fetch", "origin", BASE], { cwd: root });
    from = `origin/${BASE}`;
  } catch {}
  run("git", ["worktree", "add", "-b", branch, dir, from], { cwd: root });
  run("git", ["config", baseKey(branch), BASE], { cwd: root });
  const copied = copyIgnored(dir);
  if (copied.length) console.error(`copied ignored: ${copied.join(", ")}`);
  console.error(`base: ${BASE}`);
  console.log(dir);
}

// PR 元のリモートブランチを取得し、作業ブランチに反映して worktree を再作成する
function resume(args) {
  const root = gitRoot();
  const [[name], opt] = takeBase(args);
  if (!name) die("usage: bmw resume <name> [--base <branch>]");
  if (opt && !cfg.bases.includes(opt)) die(`base "${opt}" is not configured (bases: ${cfg.bases.join(", ")})`);
  // 接頭辞は起点ごとに違う。--base がなければ、リモートに存在するブランチから特定する
  const candidates = (opt ? [opt] : cfg.bases).map((b) => prefixOf(b) + name).filter((v, i, a) => a.indexOf(v) === i);
  const found = opt
    ? candidates
    : candidates.filter((b) => {
        try {
          return !!run("git", ["ls-remote", "--heads", "origin", b], { cwd: root, stdio: ["ignore", "pipe", "ignore"] });
        } catch {
          return false;
        }
      });
  if (found.length > 1) die(`ambiguous: ${found.join(", ")}; specify --base`);
  const branch = found[0] ?? candidates[0];
  const dir = wtDir(name);
  if (existsSync(dir)) die(`already exists: ${dir}`);
  try {
    run("git", ["fetch", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`], { cwd: root, stdio: "pipe" });
  } catch {
    die(`remote branch not found: origin/${branch}`);
  }
  const ok = (args) => { try { run("git", args, { cwd: root }); return true; } catch { return false; } };
  if (ok(["rev-parse", "--verify", "-q", `refs/heads/${branch}`])) {
    if (ok(["merge-base", "--is-ancestor", branch, `origin/${branch}`])) {
      run("git", ["branch", "-f", branch, `origin/${branch}`], { cwd: root }); // リモートが先行 → 追従
    } else if (!ok(["merge-base", "--is-ancestor", `origin/${branch}`, branch])) {
      die(`local ${branch} diverged from origin/${branch}; resolve manually`);
    } // ローカルが先行している場合はそのまま使う
    run("git", ["worktree", "add", dir, branch], { cwd: root });
  } else {
    run("git", ["worktree", "add", "-b", branch, dir, `origin/${branch}`], { cwd: root });
  }
  // 起点は既存 PR の比較先を優先し、なければ記録済み、なければ既定
  let prBase = "";
  try {
    prBase = run("gh", ["pr", "list", "--head", branch, "--state", "all", "--json", "baseRefName", "--jq", ".[0].baseRefName // empty"], { cwd: root, stdio: ["ignore", "pipe", "ignore"] });
  } catch {}
  const BASE = prBase || baseOfBranch(branch, root) || cfg.defaultBase;
  run("git", ["config", baseKey(branch), BASE], { cwd: root });
  console.error(`base: ${BASE}`);
  const copied = copyIgnored(dir);
  if (copied.length) console.error(`copied ignored: ${copied.join(", ")}`);
  console.log(dir);
}

function finish(name) {
  const root = gitRoot();
  const cwd = name ? wtDir(name) : process.cwd();
  const branch = run("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd });
  if (!baseOfBranch(branch, cwd)) die(`not a work branch (${cfg.bases.map((b) => prefixOf(b) + "*").join(", ")}): ${branch}`);
  if (run("git", ["status", "--porcelain"], { cwd })) die("uncommitted changes");
  // PR の比較先は start 時に記録した起点（なければ既定の起点）
  const BASE = baseOfBranch(branch, cwd);
  console.error(`base: ${BASE}`);
  run("git", ["push", "-u", "origin", branch], { cwd });
  // 同じ比較元・比較先のPRが既にあれば再利用（再試行できるように）
  const existing = run("gh", ["pr", "list", "--head", branch, "--base", BASE, "--json", "url", "--jq", ".[0].url"], { cwd });
  const url = existing || run("gh", ["pr", "create", "--base", BASE, "--head", branch, "--fill"], { cwd });
  console.log(url);
  // PR確認後に片付け（メインworktreeから実行）
  run("git", ["worktree", "remove", cwd], { cwd: root });
  console.error(`done: worktree removed. return to the original checkout: cd ${root}`);
}

// 反映先（mergesTo）の変更を、反映元の起点へ取り込む（例: main を develop へ）。子ブランチなしで行う。
// 競合がなければ merge コミットを作って起点へ直接 push する。競合があれば sync/ ブランチの worktree に
// 競合状態を残して止まる（エージェントが解消して commit → finish で PR にする）
function sync(args) {
  const root = gitRoot();
  const [[], opt] = takeBase(args);
  const BASE = opt ?? cfg.defaultBase;
  if (!cfg.bases.includes(BASE)) die(`base "${BASE}" is not configured (bases: ${cfg.bases.join(", ")})`);
  const SRC = cfg.baseInfo[BASE].mergesTo;
  if (!SRC) die(`base "${BASE}" has no mergesTo; nothing to sync from`);
  const ok = (a) => { try { run("git", a, { cwd: root, stdio: ["ignore", "pipe", "ignore"] }); return true; } catch { return false; } };
  try {
    run("git", ["fetch", "origin", BASE, SRC], { cwd: root, stdio: "pipe" });
  } catch {
    die(`cannot fetch origin/${BASE}, origin/${SRC}`);
  }
  const [to, from] = [`origin/${BASE}`, `origin/${SRC}`];
  if (ok(["merge-base", "--is-ancestor", from, to])) return console.log(`up to date: ${to} already contains ${from}`);
  // 作業ツリーに触れずに結合を試す（競合があると終了コード 1）
  let tree = "";
  try {
    tree = run("git", ["merge-tree", "--write-tree", to, from], { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).split("\n")[0];
  } catch {}
  const msg = `Merge ${SRC} into ${BASE}`;
  if (tree) {
    const commit = run("git", ["commit-tree", tree, "-p", to, "-p", from, "-m", msg], { cwd: root });
    try {
      run("git", ["push", "origin", `${commit}:refs/heads/${BASE}`], { cwd: root, stdio: "pipe" });
    } catch (e) {
      die(`push to ${BASE} was rejected (protected branch?). Resolve via a work branch: ${e.stderr ?? e.message}`);
    }
    run("git", ["fetch", "origin", BASE], { cwd: root, stdio: "pipe" });
    return console.log(`merged: ${SRC} into ${BASE} (${commit.slice(0, 7)}), pushed`);
  }
  // 競合あり: sync/ ブランチで merge を途中の状態にして渡す
  const name = `sync-${SRC}-to-${BASE}`;
  const branch = `sync/${SRC}-to-${BASE}`;
  const dir = wtDir(name);
  if (existsSync(dir)) die(`already exists: ${dir} (resolve there, commit, then run \`finish\`)`);
  run("git", ["worktree", "add", "-B", branch, dir, to], { cwd: root });
  run("git", ["config", baseKey(branch), BASE], { cwd: root });
  try {
    run("git", ["merge", "--no-ff", "-m", msg, from], { cwd: dir, stdio: "pipe" });
  } catch {}
  const files = run("git", ["diff", "--name-only", "--diff-filter=U"], { cwd: dir }).split("\n").filter(Boolean);
  console.error(`conflict: ${files.join(", ")}`);
  console.error(`resolve in ${dir}, \`git add\` and \`git commit\` (merge commit), then run \`bmw finish ${name}\` to open a PR to ${BASE}`);
  console.log(dir);
}

// PreToolUse フック: stdin の JSON を判定し、拒否時のみ deny を JSON で返す（Claude Code / Codex 共通形式）
function hook() {
  let input = {};
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return; // 解釈できない入力は通す（作業を止めない）
  }
  const command = input.tool_input?.command;
  if (typeof command !== "string") return;
  let branch = "";
  try {
    branch = run("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: input.cwd ?? process.cwd(), stdio: ["ignore", "pipe", "ignore"] });
  } catch {}
  const what = judge(command, branch, cfg);
  if (!what) return;
  console.log(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: denyMessage(what, `${DIR}/bmw.mjs`),
    },
  }));
}

// 導入先リポジトリへスクリプトを配備し、Claude Code / Codex の設定にフックを追加する（既存設定は保持）
// 使い方: bmw install [導入先リポジトリ]（省略時は現在のリポジトリ）
function install(target) {
  const root = target ? run("git", ["rev-parse", "--show-toplevel"], { cwd: path.resolve(target) }) : gitRoot();
  const dest = path.join(root, DIR);
  const srcDir = path.dirname(SELF);
  mkdirSync(dest, { recursive: true });
  if (realpathSync(srcDir) !== realpathSync(dest)) {
    for (const f of SCRIPTS) cpSync(path.join(srcDir, f), path.join(dest, f));
  } else {
    console.error("note: running from the deployed copy; scripts were not updated. To update, run: npx -y github:nekono-dev/branch-manage-workflow install");
  }
  console.log(`${DIR}/: ${SCRIPTS.join(", ")} deployed`);
  const cfgFile = path.join(dest, "config.json");
  if (!existsSync(cfgFile)) {
    writeFileSync(cfgFile, JSON.stringify(INITIAL_CONFIG, null, 2) + "\n");
    console.log(`${DIR}/config.json: created (edit bases, defaultBase)`);
  } else console.log(`${DIR}/config.json: kept`);
  // 配備先の設定からマニュアルを生成する（install と更新のたびに最新にする）。出力先は設定の manualFile（既定 docs/BRANCHES.md）
  let manualFile = "docs/BRANCHES.md";
  try {
    const c = loadConfig(dest);
    manualFile = c.manualFile;
    const out = path.join(root, manualFile);
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, manual(c));
    console.log(`${manualFile}: generated`);
  } catch (e) {
    console.log(`${manualFile}: skipped (${e.message})`);
  }
  // worktree でも、どのクライアントでも同じ形で解決できるよう git からルートを引く
  // node が無い環境ではフックが静かに無効化されないよう、終了コード 2（ブロック）で理由を出して止める
  const command = `command -v node >/dev/null 2>&1 || { echo "node not found: bmw hook disabled" >&2; exit 2; }; node "$(git rev-parse --show-toplevel)/${DIR}/bmw.mjs" hook`;
  for (const f of [".claude/settings.json", ".codex/hooks.json"]) {
    try {
      console.log(`${f}: ${addHook(path.join(root, f), command)}`);
    } catch (e) {
      console.log(`${f}: skipped (${e.message})`);
    }
  }
  try {
    run("gh", ["--version"], { stdio: "pipe" });
  } catch {
    console.error("warning: gh (GitHub CLI) not found; `finish` needs it to create PRs");
  }
  console.error(`note: commit ${DIR}/ and the hook settings so worktrees contain them. Codex requires trusting the hook manually.`);
}

// 運用マニュアルを標準出力へ（--out <file> でファイルへ保存）。配布先のメンバー向けなので日本語
function manualCmd(args) {
  const i = args.indexOf("--out");
  const text = manual(cfg);
  if (i < 0) return process.stdout.write(text);
  if (!args[i + 1]) die("--out requires a file path");
  const out = path.resolve(args[i + 1]);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, text);
  console.error(`written: ${out}`);
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === "start") start(process.argv.slice(3));
else if (cmd === "finish") finish(arg);
else if (cmd === "resume") resume(process.argv.slice(3));
else if (cmd === "sync") sync(process.argv.slice(3));
else if (cmd === "hook") hook();
else if (cmd === "install") install(arg);
else if (cmd === "manual") manualCmd(process.argv.slice(3));
else die("usage: bmw <start|finish|resume|sync|hook|install|manual> [name] [--base <branch>]");
