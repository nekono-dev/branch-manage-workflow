import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { addHook, addPermission } from "../src/install.mjs";

const tmp = () => path.join(mkdtempSync(path.join(tmpdir(), "bmw-")), "settings.json");
const CMD = 'node "/x/bin/bmw.mjs" hook';

test("新規ファイルに追加する", () => {
  const f = tmp();
  assert.equal(addHook(f, CMD), "added");
  assert.equal(JSON.parse(readFileSync(f, "utf8")).hooks.PreToolUse[0].hooks[0].command, CMD);
});

test("既存の設定とフックを保持して追加する", () => {
  const f = tmp();
  const orig = {
    permissions: { allow: ["Bash(ls)"] },
    hooks: { PreToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "other" }] }], Stop: [{ hooks: [] }] },
  };
  writeFileSync(f, JSON.stringify(orig));
  assert.equal(addHook(f, CMD), "added");
  const c = JSON.parse(readFileSync(f, "utf8"));
  assert.deepEqual(c.permissions, orig.permissions);
  assert.deepEqual(c.hooks.Stop, orig.hooks.Stop);
  assert.equal(c.hooks.PreToolUse.length, 2);
  assert.equal(c.hooks.PreToolUse[0].hooks[0].command, "other");
});

test("再実行しても重複しない／パス変更時は更新する", () => {
  const f = tmp();
  addHook(f, CMD);
  assert.equal(addHook(f, CMD), "unchanged");
  assert.equal(addHook(f, 'node "/y/bin/bmw.mjs" hook'), "updated");
  assert.equal(JSON.parse(readFileSync(f, "utf8")).hooks.PreToolUse.length, 1);
});

test("壊れた JSON は上書きせず例外", () => {
  const f = tmp();
  writeFileSync(f, "{ broken");
  assert.throws(() => addHook(f, CMD), /invalid JSON/);
  assert.equal(readFileSync(f, "utf8"), "{ broken");
});

test("許可ルールは既存の設定を保持して追加し、重複させない", () => {
  const f = tmp();
  writeFileSync(f, JSON.stringify({ permissions: { allow: ["Bash(ls)"], deny: ["Bash(rm:*)"] } }));
  const rule = "Bash(node .branch-manage-workflow/bmw.mjs finish:*)";
  assert.equal(addPermission(f, rule), "added");
  assert.equal(addPermission(f, rule), "unchanged");
  assert.deepEqual(JSON.parse(readFileSync(f, "utf8")).permissions, { allow: ["Bash(ls)", rule], deny: ["Bash(rm:*)"] });
});

test("permissions.allow が配列でなければ変更せず例外", () => {
  const f = tmp();
  const orig = JSON.stringify({ permissions: { allow: "Bash(ls)" } });
  writeFileSync(f, orig);
  assert.throws(() => addPermission(f, "Bash(x)"), /not an array/);
  assert.equal(readFileSync(f, "utf8"), orig);
});

test("SessionStart にも matcher なしで追加でき、PreToolUse とは別に更新される", () => {
  const f = tmp();
  const ctx = 'node "/x/bin/bmw.mjs" context';
  addHook(f, CMD);
  assert.equal(addHook(f, ctx, null, "SessionStart"), "added");
  assert.equal(addHook(f, ctx, null, "SessionStart"), "unchanged");
  assert.equal(addHook(f, ctx.replace("/x/", "/y/"), null, "SessionStart"), "updated");
  const { hooks } = JSON.parse(readFileSync(f, "utf8"));
  assert.equal(hooks.PreToolUse[0].hooks[0].command, CMD);
  assert.equal(hooks.SessionStart.length, 1);
  assert.ok(!("matcher" in hooks.SessionStart[0]));
});
