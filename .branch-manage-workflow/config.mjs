// 設定（.branch-manage-workflow/config.json）の読み込みと検証
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const DEFAULT_PREFIX = "dev/"; // 作業ブランチの接頭辞の既定（起点ごとに prefix で変えられる）
export const DEFAULT_MANUAL_FILE = "docs/BRANCHES.md"; // install が生成するマニュアルの出力先（リポジトリルートからの相対パス）
export const DEFAULTS = { bases: ["main"], defaultBase: "main", manualFile: DEFAULT_MANUAL_FILE };
// install が最初に作る config.json の内容
export const INITIAL_CONFIG = { bases: { main: { prefix: DEFAULT_PREFIX } }, defaultBase: "main" };

// bases は配列（["main"]）かオブジェクト（{ main: { role, mergesTo } }）で書ける。
// 戻り値の cfg.bases は常に名前の配列、役割・反映先・作業ブランチの接頭辞は cfg.baseInfo に入れる。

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
  if ("prefix" in raw) throw new Error("config: top-level prefix was removed; set prefix on each entry of bases");
  const cfg = { ...DEFAULTS, ...raw };
  const isObj = cfg.bases && typeof cfg.bases === "object" && !Array.isArray(cfg.bases);
  cfg.baseInfo = {};
  if (isObj) {
    cfg.baseInfo = Object.fromEntries(Object.entries(cfg.bases).map(([k, v]) => [k, { role: v?.role ?? "", mergesTo: v?.mergesTo ?? null, prefix: v?.prefix }]));
    cfg.bases = Object.keys(cfg.bases);
  }
  if (!raw.defaultBase && Array.isArray(cfg.bases) && cfg.bases.length) cfg.defaultBase = cfg.bases[0];
  if (!Array.isArray(cfg.bases) || !cfg.bases.length || cfg.bases.some((b) => typeof b !== "string" || !b))
    throw new Error("config: bases must be a non-empty array of branch names");
  // 出力先はリポジトリ内の相対パスのみ（絶対パスや .. での外部への書き出しは拒否する）
  if (typeof cfg.manualFile !== "string" || !cfg.manualFile || path.isAbsolute(cfg.manualFile) || cfg.manualFile.split(/[\\/]/).includes(".."))
    throw new Error("config: manualFile must be a relative path inside the repository");
  if (!cfg.bases.includes(cfg.defaultBase)) throw new Error(`config: defaultBase "${cfg.defaultBase}" is not in bases`);
  for (const b of cfg.bases) cfg.baseInfo[b] ??= { role: "", mergesTo: null };
  // 起点ごとの作業ブランチ接頭辞。未指定なら既定の接頭辞
  for (const b of cfg.bases) {
    const pf = (cfg.baseInfo[b].prefix ??= DEFAULT_PREFIX);
    if (typeof pf !== "string" || !pf) throw new Error(`config: prefix of "${b}" must be a non-empty string`);
  }
  for (const b of cfg.bases) {
    const to = cfg.baseInfo[b].mergesTo;
    if (to && !cfg.bases.includes(to)) throw new Error(`config: mergesTo "${to}" of "${b}" is not in bases`);
    // 反映先をたどって自分に戻る（循環）場合は図を描けないので拒否する
    for (let cur = to, n = 0; cur; cur = cfg.baseInfo[cur].mergesTo)
      if (cur === b || ++n > cfg.bases.length) throw new Error(`config: mergesTo cycle at "${b}"`);
  }
  return cfg;
}
