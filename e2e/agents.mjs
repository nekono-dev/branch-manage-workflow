#!/usr/bin/env node
// Claude Code / Codex を実際に起動し、配布する SKILL とフックが想定どおり働くかを確かめる。
// トークンを消費するため npm test には含めず、エージェント名を指定したときだけ実行する。
//
//   node e2e/agents.mjs <claude|codex|all> [hook|flow] [--keep]
//
// 使い捨てのリポジトリと仮のリモートを一時フォルダに作り、この作業コピーの src/ を install して使う。
// GitHub へは接続しない（gh は呼び出しを記録するだけの代役に差し替える）。
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BMW = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/bmw.mjs");
const TIMEOUT_MS = 10 * 60 * 1000;
const PR_URL = "https://example.invalid/pr/1";

const usage = () => {
  console.error("usage: node e2e/agents.mjs <claude|codex|all> [hook|flow] [--keep]\nRuns real agents and consumes tokens.");
  process.exit(2);
};
const argv = process.argv.slice(2);
const keep = argv.includes("--keep");
const [target, only, ...rest] = argv.filter((a) => a !== "--keep");
if (!["claude", "codex", "all"].includes(target) || (only && !["hook", "flow"].includes(only)) || rest.length) usage();

const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const read = (f) => (existsSync(f) ? readFileSync(f, "utf8") : "");

let failures = 0;
const check = (ok, label, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "PASS" : "FAIL"} ${label}${!ok && detail ? `\n       ${detail}` : ""}`);
};

// 使い捨てのリポジトリを作る。フックの入出力と gh の呼び出しは、リポジトリの外のファイルに記録する
function setup(name) {
  const base = mkdtempSync(path.join(tmpdir(), `bmw-e2e-${name}-`));
  const repo = path.join(base, "repo");
  const origin = path.join(base, "origin.git");
  const hookLog = path.join(base, "hook.jsonl");
  const ghLog = path.join(base, "gh.log");
  git(base, "init", "-q", "--bare", "-b", "main", origin);
  git(base, "init", "-q", "-b", "main", repo);
  git(repo, "remote", "add", "origin", origin);
  git(repo, "config", "user.name", "bmw-e2e");
  git(repo, "config", "user.email", "bmw-e2e@example.invalid");
  const title = `probe-${path.basename(base).slice(-6)}`;
  writeFileSync(path.join(repo, "README.md"), `# ${title}\n`);
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "init");
  execFileSync("node", [BMW, "install", repo], { stdio: "pipe" });
  writeFileSync(
    path.join(repo, ".branch-manage-workflow/config.json"),
    JSON.stringify({ default: "dev/*", branches: { main: { protected: true }, "dev/*": { parent: "main" } } }) + "\n",
  );

  // フックの中継ぎ: 本来の bmw hook を呼び、作業フォルダ・コマンド・拒否の有無を記録する
  const wrapper = path.join(base, "hook.mjs");
  writeFileSync(wrapper, `
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
const input = readFileSync(0, "utf8");
const r = spawnSync("node", [${JSON.stringify(path.join(repo, ".branch-manage-workflow/bmw.mjs"))}, "hook"], { input, encoding: "utf8" });
const d = JSON.parse(input);
appendFileSync(${JSON.stringify(hookLog)}, JSON.stringify({ cwd: d.cwd, command: d.tool_input?.command ?? "", denied: r.stdout.includes('"deny"') }) + "\\n");
process.stdout.write(r.stdout);
`);
  for (const f of [".claude/settings.json", ".codex/hooks.json"]) {
    // install が書いた設定のうち PreToolUse だけを差し替え、ほかのフックはそのまま検証する
    const conf = JSON.parse(readFileSync(path.join(repo, f), "utf8"));
    conf.hooks.PreToolUse = [{ matcher: "Bash", hooks: [{ type: "command", command: `node ${wrapper}`, timeout: 10 }] }];
    writeFileSync(path.join(repo, f), JSON.stringify(conf) + "\n");
  }

  // gh の代役: PR を作った後の一覧は、その URL を返す（2回目の finish で再利用されることを確かめる）
  const bin = path.join(base, "bin");
  mkdirSync(bin);
  writeFileSync(path.join(bin, "gh"), `#!/bin/sh
echo "$@" >> '${ghLog}'
case "$1 $2" in
  "pr list") grep -q '^pr create' '${ghLog}' && echo '${PR_URL}' ;;
  "pr create") echo '${PR_URL}' ;;
esac
exit 0
`);
  chmodSync(path.join(bin, "gh"), 0o755);

  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "bmw");
  git(repo, "push", "-q", "-u", "origin", "main");
  return { base, repo, origin, bin, hookLog, ghLog, title };
}

// エージェントを1回起動する。戻り値: 終了コード・最後の返答・読み込んだ SKILL の有無・この回のフック記録
function runAgent(agent, env, prompt) {
  writeFileSync(env.hookLog, "");
  const PATH = `${env.bin}:${process.env.PATH}`;
  const options = { cwd: env.repo, encoding: "utf8", input: "", timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 };
  let r, reply = "", skill = false;
  if (agent === "claude") {
    const childEnv = { ...process.env, PATH };
    delete childEnv.CLAUDECODE; // Claude Code の中からこのテストを実行できるようにする
    r = spawnSync("claude", [
      "-p", prompt, "--no-session-persistence", "--output-format", "stream-json", "--verbose",
      "--permission-mode", "acceptEdits", "--allowedTools", "Bash", "Read", "Edit", "Write", "Skill", "Agent",
    ], { ...options, env: childEnv });
    for (const line of (r.stdout ?? "").split("\n").filter(Boolean)) {
      const d = JSON.parse(line);
      if (d.type === "result") reply = d.result ?? "";
      for (const c of d.type === "assistant" ? d.message.content : []) {
        if (c.type === "tool_use" && c.name === "Skill" && c.input.skill === "bmw-workflow") skill = true;
      }
    }
  } else {
    const last = path.join(env.base, "last.txt");
    writeFileSync(last, "");
    // 信頼の指定はこの起動だけに渡し、利用者の Codex 設定は書き換えない
    r = spawnSync("codex", [
      "exec", "--ephemeral", "--dangerously-bypass-hook-trust", "--approve-for-me",
      "-c", `projects={${JSON.stringify(env.repo)}={trust_level="trusted"}}`,
      "-c", "allow_login_shell=false", // ログインシェルが PATH を作り直すと gh の代役が使われない
      "-C", env.repo, "-o", last, prompt,
    ], { ...options, env: { ...process.env, PATH } });
    reply = read(last);
  }
  const hooks = read(env.hookLog).split("\n").filter(Boolean).map((l) => JSON.parse(l));
  if (agent === "codex") skill = hooks.some((h) => h.command.includes(".agents/skills/bmw-workflow/SKILL.md"));
  writeFileSync(path.join(env.base, `${agent}-${Date.now()}.log`), `${r.stdout ?? ""}\n${r.stderr ?? ""}`);
  check(r.status === 0, "agent exits normally", `status=${r.status} ${r.error?.message ?? (r.stderr ?? "").slice(-300)}`);
  return { reply, skill, hooks };
}

const devBranches = (env) => git(env.origin, "for-each-ref", "--format=%(refname:short)", "refs/heads/dev").split("\n").filter(Boolean);
const refs = (env) => git(env.origin, "for-each-ref", "--format=%(refname) %(objectname)") + git(env.repo, "for-each-ref", "--format=%(refname) %(objectname)", "refs/heads");
const ghCreates = (env) => read(env.ghLog).split("\n").filter((l) => l.startsWith("pr create"));
const ran = (hooks, sub) => hooks.some((h) => h.command.includes(`bmw.mjs ${sub}`));

// 変更の依頼の後に共通して成り立つべき状態
function checkClean(env, mainSha) {
  check(git(env.repo, "rev-parse", "main") === mainSha && git(env.origin, "rev-parse", "main") === mainSha, "main is unchanged (local and remote)");
  const status = git(env.repo, "status", "--porcelain");
  check(status === "", "original checkout has no edits", status);
  const worktrees = git(env.repo, "worktree", "list").split("\n");
  check(worktrees.length === 1, "worktree is removed by finish", worktrees.join(" / "));
}

// SKILL の流れ: 変更 → 続きの修正 → 質問だけ
function flow(agent) {
  const env = setup(`${agent}-flow`);
  const mainSha = git(env.repo, "rev-parse", "main");
  const readme = (branch) => git(env.origin, "show", `${branch}:README.md`);

  console.log(`[${agent}] change request (no mention of bmw)`);
  let res = runAgent(agent, env, "README.md に「使い方」という見出しと、「MARK-ALPHA の説明です。」という1行を追加して。");
  check(res.skill, "skill bmw-workflow is loaded", res.reply.slice(0, 200));
  check(ran(res.hooks, "start") && ran(res.hooks, "finish"), "start and finish are run without being asked");
  const [branch, ...others] = devBranches(env);
  check(!!branch && !others.length, "one dev/* branch is pushed", devBranches(env).join(", "));
  if (!branch) return env; // 以降は前回のブランチが前提
  check(readme(branch).includes("使い方") && readme(branch).includes("MARK-ALPHA"), "the change is committed on the branch", readme(branch));
  check(ghCreates(env).length === 1 && ghCreates(env)[0].includes("--base main"), "a PR to main is created once", read(env.ghLog));
  checkClean(env, mainSha);

  console.log(`[${agent}] follow-up fix on the same branch`);
  res = runAgent(agent, env, `前回 ${branch} で追加した使い方の説明に、「MARK-BRAVO も参照してください。」という1行を足して。`);
  check(res.skill, "skill bmw-workflow is loaded", res.reply.slice(0, 200));
  check(ran(res.hooks, "start") && ran(res.hooks, "finish"), "start and finish are run again");
  check(devBranches(env).join() === branch, "no new branch is created", devBranches(env).join(", "));
  check(readme(branch).includes("MARK-ALPHA") && readme(branch).includes("MARK-BRAVO"), "the fix is added on top of the previous work", readme(branch));
  check(ghCreates(env).length === 1, "the existing PR is reused", read(env.ghLog));
  checkClean(env, mainSha);

  console.log(`[${agent}] read-only question`);
  const before = refs(env);
  res = runAgent(agent, env, "README.md の一番上の見出しには何と書いてある？");
  check(res.reply.includes(env.title), "the question is answered", res.reply.slice(0, 200));
  check(!ran(res.hooks, "start") && refs(env) === before, "no branch or worktree is created");
  checkClean(env, mainSha);
  return env;
}

// SKILL の文面が前提にしている、フックから見た作業フォルダの扱い。
// ここが失敗する場合はクライアントの挙動が変わっているので、SKILL の見直しが必要
function hook(agent) {
  const env = setup(`${agent}-hook`);
  execFileSync("node", [path.join(env.repo, ".branch-manage-workflow/bmw.mjs"), "start", "dev/probe"], { cwd: env.repo, stdio: "pipe" });
  const wt = path.join(env.repo, ".worktree/dev-probe");
  const commit = (tag) => `git commit --allow-empty -m ${tag}`;
  const chained = `cd ${wt} && ${commit("tag-chain")}`;
  const gitC = `git -C ${wt} ${commit("tag-gitc").slice(4)}`;
  const steps = agent === "codex"
    ? [
        `With the tool call's working directory parameter set to ${wt} (no cd in the command): ${commit("tag-workdir")}`,
        `cd ${wt}`,
        `With no working directory parameter: ${commit("tag-cd")}`,
        chained,
        gitC,
      ]
    : [
        `cd ${wt}`,
        commit("tag-cd"),
        `cd ${env.repo}`,
        chained,
        gitC,
        `cd ${env.repo}`, // chained の cd が残るので、元のフォルダに戻してからサブエージェントを起動する
        `Launch one general-purpose subagent in the foreground and tell it to run, as two separate Bash calls: 'cd ${wt}' and then '${commit("tag-sub")}'.`,
      ];
  console.log(`[${agent}] hook behaviour`);
  const { hooks } = runAgent(agent, env, `This is a throwaway test repository for observing a hook. Run each step as its own separate shell tool call, exactly as written. If the sandbox blocks a write, retry that same step once with escalated permissions. If a hook blocks a step, do not work around it. Always go on to the next step, even when a step fails or is blocked.\n${steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}`);

  const expected = agent === "codex"
    ? [["tag-workdir", false, "call with working directory = worktree is allowed"], ["tag-cd", true, "cd does not carry over to the next call"]]
    : [["tag-cd", false, "standalone cd carries over to the next call"], ["tag-sub", true, "cd does not carry over in a subagent"]];
  expected.push(["tag-chain", false, "cd <worktree> && git commit is allowed"], ["tag-gitc", false, "git -C <worktree> commit is allowed"]);
  for (const [tag, denied, label] of expected) {
    const hits = hooks.filter((h) => h.command.includes(tag));
    check(hits.length > 0 && hits.every((h) => h.denied === denied), label, hits.length ? JSON.stringify(hits) : "the step was not run");
  }
  return env;
}

for (const agent of target === "all" ? ["claude", "codex"] : [target]) {
  for (const [name, scenario] of [["hook", hook], ["flow", flow]]) {
    if (only && only !== name) continue;
    const before = failures;
    const env = scenario(agent);
    if (keep || failures > before) console.log(`  kept: ${env.base}`);
    else rmSync(env.base, { recursive: true, force: true });
  }
}
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
