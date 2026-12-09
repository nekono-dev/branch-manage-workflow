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

// 起点ブランチの反映関係を、各ブランチに作業ブランチの例を載せた gitGraph にする。
// 反映先を持たない起点（main など）が軸。最初の軸を主線とし、他の軸は主線から分岐させる。
export function gitGraph(cfg) {
  const { bases, baseInfo } = cfg;
  const roots = bases.filter((b) => !baseInfo[b].mergesTo);
  const children = (b) => bases.filter((c) => baseInfo[c].mergesTo === b);
  const lines = [`%%{init: ${JSON.stringify(initConfig(roots[0]))}}%%`, "gitGraph", "  commit"];
  const work = (b) => {
    // 作業ブランチの例: 起点から分岐し、コミットを重ねて PR で起点へ戻る
    const w = `${baseInfo[b].prefix}for-${b}`;
    lines.push(`  branch ${q(w)}`, `  checkout ${q(w)}`, "  commit", "  commit", `  checkout ${q(b)}`, `  merge ${q(w)} tag: "PR"`);
  };
  const walk = (b, parent) => {
    if (parent) lines.push(`  checkout ${q(parent)}`, `  branch ${q(b)}`, `  checkout ${q(b)}`, "  commit");
    for (const c of children(b)) walk(c, b);
    work(b);
    if (baseInfo[b].mergesTo) lines.push(`  checkout ${q(parent)}`, `  merge ${q(b)} tag: "PR"`);
  };
  walk(roots[0], null);
  for (const r of roots.slice(1)) walk(r, roots[0]); // 他の軸は主線へ戻さない
  return lines.join("\n");
}

export function manual(cfg) {
  const { bases, baseInfo, defaultBase } = cfg;
  const rows = bases.map((b) => {
    const to = baseInfo[b].mergesTo;
    return `| \`${b}\` | ${baseInfo[b].role || "-"} | ${b === defaultBase ? "はい（既定）" : "はい"} | \`${baseInfo[b].prefix}*\` | ${to ? `\`${to}\`` : "-"} |`;
  });
  return `# ブランチ運用

作業は起点ブランチごとに決まった接頭辞の作業ブランチで行い、その起点への PR で取り込みます。ある起点から作るブランチは、その起点の接頭辞で始めなければなりません（エージェントのフックでも強制されます）。起点ブランチへ直接コミット・マージ・push はしません。一方、作業ブランチ同士の結合は自由です（たとえば \`fix/\` のブランチを \`dev/\` のブランチへマージして構いません）。

## 起点ブランチ

| ブランチ | 役割 | 作業の起点にできる | 作業ブランチの接頭辞 | 反映先 |
|---|---|---|---|---|
${rows.join("\n")}

## ブランチ関係図

各線がブランチ、丸がコミット、合流が PR によるマージです（作業ブランチは例）。

\`\`\`mermaid
${gitGraph(cfg)}
\`\`\`

## 手順

1. 作業を始める: \`node .branch-manage-workflow/bmw.mjs start <名前> [--base <起点>]\`（起点を省略すると \`${defaultBase}\`）
2. \`.worktree/<名前>\` で作業してコミットする
3. 終える: \`node .branch-manage-workflow/bmw.mjs finish\`（起点への PR が作られ、worktree が片付く）
4. PR 後に追加の作業が必要になったら: \`node .branch-manage-workflow/bmw.mjs resume <名前>\`
5. 反映先（たとえば \`main\`）の変更を起点（たとえば \`develop\`）へ取り込む: \`node .branch-manage-workflow/bmw.mjs sync [--base <起点>]\`。競合がなければ作業ブランチなしでその場で取り込まれます。競合があれば \`.worktree/\` に競合状態の worktree ができるので、解消してコミットし、\`finish\` で PR にします（PR で解消内容を確認できます）。
`;
}
