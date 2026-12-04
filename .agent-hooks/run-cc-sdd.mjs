import { lstatSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const hooksDir = dirname(fileURLToPath(import.meta.url));
const cacheDir = join(hooksDir, "..", ".cache");
const script = process.argv[2];
const entries = ["install-cc-sdd", "freshness", "kiro-gate", "delegate"];

if (!entries.includes(script)) {
  process.stderr.write("cc-sdd の実行対象を指定してください。\n");
  process.exit(2);
}

function ensureDirectory(directory) {
  try {
    mkdirSync(directory, { mode: 0o700 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  if (!lstatSync(directory).isDirectory()) {
    throw new Error(`リポジトリ内のディレクトリが必要です: ${directory}`);
  }
  return directory;
}

ensureDirectory(cacheDir);
process.env.TMPDIR = ensureDirectory(join(cacheDir, "tmp"));
process.env.npm_config_cache = ensureDirectory(join(cacheDir, "npm"));

const entry = join(hooksDir, "cc-sdd-bootstrap", `${script}.mjs`);
process.argv.splice(1, 2, entry);
await import(pathToFileURL(entry).href);
