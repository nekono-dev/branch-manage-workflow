// PreToolUse 用の判定ロジック（純粋関数）。入出力は持たない。
// 保護ブランチへの直接マージ・コミット・push を招くコマンドを検出し、拒否理由を返す。

// コマンド文字列を ; && || | 改行で分割する（引用符内は考慮しない簡易実装）
const splitSegments = (cmd) => cmd.split(/&&|\|\||[;|\n]/).map((s) => s.trim()).filter(Boolean);

// 先頭の環境変数代入・sudo 等を除いたトークン列にする
function tokenize(segment) {
  const t = segment.split(/\s+/).filter(Boolean);
  while (t.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0]) || t[0] === "sudo" || t[0] === "env")) t.shift();
  return t;
}

// git のグローバルオプション（-C <path> / -c <k=v> / --no-pager 等）を飛ばしてサブコマンドを得る
function gitSub(tokens) {
  let i = 1;
  while (i < tokens.length) {
    const x = tokens[i];
    if (x === "-C" || x === "-c" || x === "--git-dir" || x === "--work-tree") i += 2;
    else if (x.startsWith("-")) i += 1;
    else break;
  }
  return { sub: tokens[i], args: tokens.slice(i + 1) };
}

// push の宛先が保護ブランチか（main / HEAD:main / refs/heads/main / +main / :main 削除含む）
const pushTargetsBase = (args, bases) =>
  args.some((a) => !a.startsWith("-") && bases.some((base) => [base, `refs/heads/${base}`].some((b) => a === b || a.endsWith(`:${b}`) || a === `+${b}`)));

// ブランチを作成するコマンドから { name, start } を取り出す（作成でなければ null）。start は未指定なら null
function createdBranch(sub, args) {
  const pos = (xs) => xs.filter((a) => !a.startsWith("-"));
  const flagVal = (flags) => {
    const i = args.findIndex((a) => flags.includes(a));
    return i >= 0 ? { name: args[i + 1], rest: args.slice(i + 2) } : null;
  };
  if (sub === "checkout" || sub === "switch") {
    const f = flagVal(sub === "checkout" ? ["-b", "-B"] : ["-c", "-C", "--create", "--force-create"]);
    return f && f.name ? { name: f.name, start: pos(f.rest)[0] ?? null } : null;
  }
  if (sub === "branch") {
    // 削除・改名・一覧などは作成ではない
    if (args.some((a) => /^(-[dDmMcClurav]|--(delete|move|copy|list|show-current|set-upstream-to|unset-upstream|contains|merged|no-merged|remotes|all|verbose))/.test(a))) return null;
    const [name, start] = pos(args);
    return name ? { name, start: start ?? null } : null;
  }
  if (sub === "worktree" && args[0] === "add") {
    const f = flagVal(["-b", "-B"]);
    if (!f || !f.name) return null;
    const rest = pos(args.slice(1).filter((a) => a !== f.name)); // [path, start?]
    return { name: f.name, start: rest[1] ?? null };
  }
  return null;
}

const normalizeRef = (r) => r.replace(/^refs\/(heads|remotes\/origin)\//, "").replace(/^origin\//, "");

// 起点ブランチから作るブランチは、その起点の接頭辞で始まっていなければならない
function checkCreation(created, branch, cfg) {
  const start = created.start && created.start !== "HEAD" ? normalizeRef(created.start) : branch;
  if (!cfg.bases.includes(start)) return null; // 起点以外から作るブランチは対象外
  const prefix = cfg.baseInfo[start].prefix;
  if (created.name.startsWith(prefix)) return null;
  return `branch "${created.name}" cut from ${start} must be named "${prefix}*"`;
}

/**
 * @param {string} command 実行しようとするシェルコマンド
 * @param {string} branch 現在のブランチ名
 * @param {{bases: string[], baseInfo: Record<string, {prefix: string}>}} cfg 設定（起点ブランチと接頭辞）
 * @returns {string|null} 拒否理由（許可なら null）
 */
export function judge(command, branch, cfg) {
  const { bases } = cfg;
  const onBase = bases.includes(branch);
  for (const seg of splitSegments(command)) {
    const t = tokenize(seg);
    if (t[0] === "gh" && t[1] === "pr" && t[2] === "merge") return "gh pr merge";
    if (t[0] !== "git") continue;
    const { sub, args } = gitSub(t);
    if (sub === "push" && (pushTargetsBase(args, bases) || (onBase && !args.some((a) => !a.startsWith("-") && a !== "origin"))))
      return `git push to ${bases.join("/")}`;
    if (onBase && ["merge", "commit", "cherry-pick", "push"].includes(sub)) return `git ${sub} on ${branch}`;
    const created = createdBranch(sub, args);
    const bad = created && checkCreation(created, branch, cfg);
    if (bad) return bad;
  }
  return null;
}

export const denyMessage = (what, tool) =>
  `blocked: ${what}. Use \`node ${tool} start <name> [--base <branch>]\` (it creates the correctly named branch and a worktree), commit there, then \`node ${tool} finish\` to open a PR. Do not change base branches directly.`;
