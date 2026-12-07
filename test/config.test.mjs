import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { loadConfig } from "../src/config.mjs";

const dirWith = (obj) => {
  const d = mkdtempSync(path.join(tmpdir(), "bmw-c-"));
  if (obj !== undefined) writeFileSync(path.join(d, "config.json"), typeof obj === "string" ? obj : JSON.stringify(obj));
  return d;
};

test("ファイルなしは既定値", () => assert.deepEqual(loadConfig(dirWith()), { prefix: "dev/", bases: ["main"], defaultBase: "main" }));
test("defaultBase 省略時は bases の先頭", () => assert.equal(loadConfig(dirWith({ bases: ["develop", "main"] })).defaultBase, "develop"));
test("defaultBase が bases に無いと例外", () => assert.throws(() => loadConfig(dirWith({ bases: ["main"], defaultBase: "x" })), /not in bases/));
test("bases が空だと例外", () => assert.throws(() => loadConfig(dirWith({ bases: [] })), /bases/));
test("壊れた JSON は例外", () => assert.throws(() => loadConfig(dirWith("{")), /invalid JSON/));
