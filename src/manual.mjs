// 設定からブランチ運用マニュアル（Markdown、Mermaid の gitGraph 入り）を生成する

// 色を使わない見た目（黒の細線、ブランチ名は白地に黒枠）。
// themeVariables だけでも白黒で読める（ブランチ名は黒地に白文字）。themeCSS を解釈する描画環境では細線にする。
const range = Array.from({ length: 8 }, (_, i) => i);
function initConfig(mainBranchName) {
  const themeVariables = {
    background: "#ffffff", lineColor: "#000000", primaryColor: "#ffffff", secondaryColor: "#ffffff", tertiaryColor: "#ffffff", mainBkg: "#ffffff",
    commitLabelColor: "#000000", commitLabelBackground: "#ffffff", tagLabelColor: "#000000", tagLabelBackground: "#ffffff", tagLabelBorder: "#000000",
    ...Object.fromEntries(range.flatMap((i) => [[`git${i}`, "#000000"], [`gitInv${i}`, "#ffffff"], [`gitBranchLabel${i}`, "#ffffff"]])),
  };
  const themeCSS =
    ".arrow{stroke-width:2px !important}.commit{stroke-width:2px !important}" +
    ".branchLabelBkg{fill:#fff !important;stroke:#000 !important;stroke-width:1.5px !important}" +
    range.map((i) => `.branch-label${i}{fill:#000 !important}`).join("");
  return { theme: "base", themeVariables, themeCSS, gitGraph: { mainBranchName, showCommitLabel: false } };
}

const q = (name) => `"${name}"`; // gitGraph のブランチ名は / を含むため引用符で囲む

// ブランチの親子関係を、各ブランチに作業ブランチの例を載せた gitGraph にする。
// 親を持たない固定名（main など）が軸。最初の軸を主線とし、他の軸は主線から分岐させる。
// 固定名は親から分岐し、finish で PR を作るもの（pr が none 以外）は親へ PR で合流する。
// パターン（dev/* など）は例の枝を1本描き、pr が none のもの（release/* など）は合流させず伸ばしたままにする。
export function gitGraph(cfg) {
  const entries = Object.values(cfg.branches);
  const roots = entries.filter((e) => !e.pattern && !e.parent).map((e) => e.key);
  const children = (b, pattern) => entries.filter((e) => e.parent === b && e.pattern === pattern);
  const lines = [`%%{init: ${JSON.stringify(initConfig(roots[0]))}}%%`, "gitGraph", "  commit"];
  const example = (e) => {
    // パターンの例: 親から分岐し、コミットを重ねる。PR を作るものは親へ戻す
    const w = `${e.prefix}example`;
    lines.push(`  checkout ${q(e.parent)}`, `  branch ${q(w)}`, `  checkout ${q(w)}`, "  commit", "  commit");
    if (e.pr !== "none") lines.push(`  checkout ${q(e.parent)}`, `  merge ${q(w)} tag: "PR"`);
  };
  const walk = (e) => {
    if (e.parent) lines.push(`  checkout ${q(e.parent)}`, `  branch ${q(e.key)}`, `  checkout ${q(e.key)}`, "  commit");
    for (const c of children(e.key, false)) walk(c);
    for (const c of children(e.key, true)) example(c);
    if (e.parent && e.pr !== "none") lines.push(`  checkout ${q(e.parent)}`, `  merge ${q(e.key)} tag: "PR"`);
  };
  for (const r of roots) walk(cfg.branches[r]); // 他の軸も主線へは戻さない（親がないため）
  return lines.join("\n");
}

const PR_LABEL = { required: "必ず作る", optional: "`--pr` で作る", none: "作らない" };

export function manual(cfg) {
  const entries = Object.values(cfg.branches);
  const rows = entries.map((e) => {
    const name = `\`${e.key}\`${e.key === cfg.default ? "（start の既定）" : ""}`;
    return `| ${name} | ${e.role || "-"} | ${e.protected ? "はい" : "いいえ"} | ${e.parent ? `\`${e.parent}\`` : "-"} | ${e.protected ? "-" : PR_LABEL[e.pr]} |`;
  });
  const short = cfg.default ? cfg.branches[cfg.default] : null;
  const sample = short ? `${short.prefix}<名前>` : "<ブランチ名>";
  return `# ブランチ運用

ブランチごとに、切り出し元（親）、直接変更してよいか、取り込み方（PR を作るか）が決まっています。保護されたブランチへは直接コミット・マージ・push をしません（エージェントのフックでも強制されます）。名前が決まったパターン（たとえば \`dev/*\`）のブランチは、その親からだけ切れます。直接コミットする枝（PR を作らないもの）を、別の直接コミットする枝から切ることはできません。一方、作業ブランチ同士の結合は自由です（たとえば \`fix/\` のブランチを \`dev/\` のブランチへマージして構いません）。

## ブランチ一覧

| ブランチ | 役割 | 保護（直接変更不可） | 親（切り出し元・PR の宛先） | finish での PR |
|---|---|---|---|---|
${rows.join("\n")}

## ブランチ関係図

各線がブランチ、丸がコミット、合流が PR によるマージです（パターンのブランチは例）。

\`\`\`mermaid
${gitGraph(cfg)}
\`\`\`

## 手順

1. 作業場所を用意する: \`node .branch-manage-workflow/bmw.mjs start <名前>\`。短縮名は既定の \`${cfg.default ?? "-"}\` として扱い（\`${sample}\`）、別の種類は完全名で指定する（例: \`start fix/<名前>\`）。リモートにブランチがあればそれを取得して作業を再開し、なければ親の最新から新しく切る
2. \`.worktree/<ブランチ名の / を - にした名前>\` で作業してコミットする
3. 終える: \`node .branch-manage-workflow/bmw.mjs finish\`。push し、PR が必須のブランチは親への PR を作ります（PR が任意のブランチは \`--pr\` を付けたときだけ、PR を作らない種類は push のみ）。最後に worktree とローカルブランチを片付けます（push 済みのため、リモートに残る）
4. 保護されたブランチが親を持つ場合（たとえば \`develop\` と \`main\`）、親の変更を取り込む: 作業ブランチを作らず、そのブランチ上で \`git merge <親>\` → 競合があれば手作業で解消して \`git commit\` → \`git push\`。この操作だけはフックが許可します（親の取り込みだけを含む場合に限る）。
`;
}
