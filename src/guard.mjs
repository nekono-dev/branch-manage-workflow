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

/**
 * @param {string} command 実行しようとするシェルコマンド
 * @param {string} branch 現在のブランチ名
 * @param {string[]} bases 保護ブランチ名（起点ブランチ）の一覧
 * @returns {string|null} 拒否理由（許可なら null）
 */
export function judge(command, branch, bases) {
  const onBase = bases.includes(branch);
  for (const seg of splitSegments(command)) {
    const t = tokenize(seg);
    if (t[0] === "gh" && t[1] === "pr" && t[2] === "merge") return "gh pr merge";
    if (t[0] !== "git") continue;
    const { sub, args } = gitSub(t);
    if (sub === "push" && (pushTargetsBase(args, bases) || (onBase && !args.some((a) => !a.startsWith("-") && a !== "origin"))))
      return `git push to ${bases.join("/")}`;
    if (onBase && ["merge", "commit", "cherry-pick", "push"].includes(sub)) return `git ${sub} on ${branch}`;
  }
  return null;
}

export const denyMessage = (what, bases, tool) =>
  `blocked: ${what}. Do not change ${bases.join("/")} directly. Work in a worktree: \`node ${tool} start <name>\`, commit there, then \`node ${tool} finish\` to open a PR.`;
