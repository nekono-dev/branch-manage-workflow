// 設定（.branch-manage-workflow/config.json）の読み込みと検証
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const DEFAULTS = { prefix: "dev/", bases: ["main"], defaultBase: "main" };

/** dir 直下の config.json を読む。なければ既定値。不正な内容は例外 */
export function loadConfig(dir) {
  const file = path.join(dir, "config.json");
  let raw = {};
  if (existsSync(file)) {
    try {
      raw = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      throw new Error(`invalid JSON: ${file}`);
    }
  }
  const cfg = { ...DEFAULTS, ...raw };
  if (!raw.defaultBase && Array.isArray(raw.bases) && raw.bases.length) cfg.defaultBase = raw.bases[0];
  if (typeof cfg.prefix !== "string" || !cfg.prefix) throw new Error("config: prefix must be a non-empty string");
  if (!Array.isArray(cfg.bases) || !cfg.bases.length || cfg.bases.some((b) => typeof b !== "string" || !b))
    throw new Error("config: bases must be a non-empty array of branch names");
  if (!cfg.bases.includes(cfg.defaultBase)) throw new Error(`config: defaultBase "${cfg.defaultBase}" is not in bases`);
  return cfg;
}
