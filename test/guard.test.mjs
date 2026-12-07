import assert from "node:assert/strict";
import test from "node:test";
import { judge } from "../src/guard.mjs";

const BASES = ["main", "develop"];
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
];

for (const [c, b] of deny) test(`deny: ${c} @${b}`, () => assert.ok(judge(c, b, BASES)));
for (const [c, b] of allow) test(`allow: ${c} @${b}`, () => assert.equal(judge(c, b, BASES), null));
