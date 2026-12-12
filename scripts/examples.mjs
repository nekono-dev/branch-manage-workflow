// 雛形ごとの運用マニュアルの例（docs/example/<雛形>_ja.md）を生成する。
// npm test の前に自動で実行するので、マニュアルの文面や雛形を変えると例も作り直される
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TEMPLATES, parseConfig } from "../src/config.mjs";
import { manual } from "../src/manual.mjs";

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "../docs/example");
mkdirSync(out, { recursive: true });
for (const [name, raw] of Object.entries(TEMPLATES)) writeFileSync(path.join(out, `${name}_ja.md`), manual(parseConfig(raw), "ja"));
