import assert from "node:assert/strict";
import test from "node:test";
import { judge } from "../src/guard.mjs";

const BASES = {
  bases: ["main", "develop"],
  baseInfo: { main: { prefix: "fix/" }, develop: { prefix: "dev/" } },
};
const deny = [
  ["git merge dev/x", "main"],
  ["git commit -m x", "main"],
  ["git -C . commit -m x", "main"],
  ["git cherry-pick abc", "main"],
  ["git push", "main"],
  ["git push origin main", "dev/x"],
  ["git push origin HEAD:main", "dev/x"],
  ["git push origin +dev/x:refs/heads/main", "dev/x"],
  ["git push --force origin main", "dev/x"],
  ["gh pr merge 3 --squash", "dev/x"],
  ["echo hi && git push origin main", "dev/x"],
  ["FOO=1 git commit -m x", "main"],
  ["git commit -m x", "develop"],
  ["git push origin develop", "dev/x"],
  ["git merge dev/x", "develop"],
  // 起点ごとの接頭辞を外れたブランチ作成
  ["git checkout -b dev/x main", "dev/y"],
  ["git checkout -b dev/x", "main"],
  ["git switch -c fix/x develop", "dev/y"],
  ["git switch -c feature/x origin/develop", "dev/y"],
  ["git branch dev/x main", "dev/y"],
  ["git branch fix/x", "develop"],
  ["git worktree add -b dev/x ../x main", "dev/y"],
  ["git worktree add -b fix/x ../x", "develop"],
  ["git checkout -b dev/x HEAD", "main"],
];
const allow = [
  ["git status", "main"],
  ["git log", "main"],
  ["git fetch origin main", "main"],
  ["git pull", "main"],
  ["git commit -m x", "dev/x"],
  ["git push origin developer", "dev/x"],
  ["git merge main", "dev/x"],
  ["git push -u origin dev/x", "dev/x"],
  ["gh pr create --base main", "dev/x"],
  ["node bin/bmw.mjs start foo", "main"],
  ["echo git push origin main", "dev/x"],
  // 正しい接頭辞、起点以外からの作成、作成でない branch 操作
  ["git checkout -b fix/x main", "dev/y"],
  ["git switch -c dev/x develop", "main"],
  ["git switch -c dev/x origin/develop", "main"],
  ["git checkout -b feature/x dev/y", "dev/y"],
  ["git branch -d dev/x", "main"],
  ["git branch --list", "main"],
  ["git branch -m old new", "main"],
  ["git checkout dev/x", "main"],
  ["git worktree add ../x dev/x", "main"],
  ["git worktree add -b fix/x ../x main", "dev/y"],
  // 作業ブランチ同士の結合は止めない（fix/ を dev/ へ、dev/ を fix/ へ）
  ["git merge fix/x", "dev/y"],
  ["git merge --no-ff fix/x", "dev/y"],
  ["git merge dev/y", "fix/x"],
  ["git cherry-pick abc123", "dev/y"],
  ["git rebase fix/x", "dev/y"],
  ["git checkout -b dev/z fix/x", "dev/y"],
  ["git switch -c dev/z fix/x", "fix/x"],
  ["git push origin dev/y", "dev/y"],
];

for (const [c, b] of deny) test(`deny: ${c} @${b}`, () => assert.ok(judge(c, b, BASES)));
for (const [c, b] of allow) test(`allow: ${c} @${b}`, () => assert.equal(judge(c, b, BASES), null));
