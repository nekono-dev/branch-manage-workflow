# ブランチ運用

作業は起点ブランチごとに決まった接頭辞の作業ブランチで行い、その起点への PR で取り込みます。ある起点から作るブランチは、その起点の接頭辞で始めなければなりません（エージェントのフックでも強制されます）。起点ブランチへ直接コミット・マージ・push はしません。一方、作業ブランチ同士の結合は自由です（たとえば `fix/` のブランチを `dev/` のブランチへマージして構いません）。

## 起点ブランチ

| ブランチ | 役割 | 作業の起点にできる | 作業ブランチの接頭辞 | 反映先 |
|---|---|---|---|---|
| `develop` | 統合ブランチ | はい（既定） | `dev/*` | `main` |
| `main` | リリース | はい | `fix/*` | - |

## ブランチ関係図

各線がブランチ、丸がコミット、合流が PR によるマージです（作業ブランチは例）。

```mermaid
%%{init: {"theme":"base","themeVariables":{"background":"#ffffff","lineColor":"#000000","primaryColor":"#ffffff","secondaryColor":"#ffffff","tertiaryColor":"#ffffff","mainBkg":"#ffffff","commitLabelColor":"#000000","commitLabelBackground":"#ffffff","tagLabelColor":"#000000","tagLabelBackground":"#ffffff","tagLabelBorder":"#000000","git0":"#000000","gitInv0":"#ffffff","gitBranchLabel0":"#ffffff","git1":"#000000","gitInv1":"#ffffff","gitBranchLabel1":"#ffffff","git2":"#000000","gitInv2":"#ffffff","gitBranchLabel2":"#ffffff","git3":"#000000","gitInv3":"#ffffff","gitBranchLabel3":"#ffffff","git4":"#000000","gitInv4":"#ffffff","gitBranchLabel4":"#ffffff","git5":"#000000","gitInv5":"#ffffff","gitBranchLabel5":"#ffffff","git6":"#000000","gitInv6":"#ffffff","gitBranchLabel6":"#ffffff","git7":"#000000","gitInv7":"#ffffff","gitBranchLabel7":"#ffffff"},"themeCSS":".arrow{stroke-width:2px !important}.commit{stroke-width:2px !important}.branchLabelBkg{fill:#fff !important;stroke:#000 !important;stroke-width:1.5px !important}.branch-label0{fill:#000 !important}.branch-label1{fill:#000 !important}.branch-label2{fill:#000 !important}.branch-label3{fill:#000 !important}.branch-label4{fill:#000 !important}.branch-label5{fill:#000 !important}.branch-label6{fill:#000 !important}.branch-label7{fill:#000 !important}","gitGraph":{"mainBranchName":"main","showCommitLabel":false}}}%%
gitGraph
  commit
  checkout "main"
  branch "develop"
  checkout "develop"
  commit
  branch "dev/for-develop"
  checkout "dev/for-develop"
  commit
  commit
  checkout "develop"
  merge "dev/for-develop" tag: "PR"
  checkout "main"
  merge "develop" tag: "PR"
  branch "fix/for-main"
  checkout "fix/for-main"
  commit
  commit
  checkout "main"
  merge "fix/for-main" tag: "PR"
```

## 手順

1. 作業を始める: `node .branch-manage-workflow/bmw.mjs start <名前> [--base <起点>]`（起点を省略すると `develop`）
2. `.worktree/<名前>` で作業してコミットする
3. 終える: `node .branch-manage-workflow/bmw.mjs finish`（起点への PR が作られ、worktree が片付く）
4. PR 後に追加の作業が必要になったら: `node .branch-manage-workflow/bmw.mjs resume <名前>`
5. 反映先（たとえば `main`）の変更を起点（たとえば `develop`）へ取り込む: `node .branch-manage-workflow/bmw.mjs sync [--base <起点>]`。競合がなければ作業ブランチなしでその場で取り込まれます。競合があれば `.worktree/` に競合状態の worktree ができるので、解消してコミットし、`finish` で PR にします（PR で解消内容を確認できます）。
