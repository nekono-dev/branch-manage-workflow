# ブランチ運用

ブランチごとに、切り出し元（親）、直接変更してよいか、取り込み方（PR を作るか）が決まっています。保護されたブランチへは直接コミット・マージ・push をしません（エージェントのフックでも強制されます）。名前が決まったパターン（たとえば `dev/*`）のブランチは、その親からだけ切れます。直接コミットする枝（PR を作らないもの）を、別の直接コミットする枝から切ることはできません。一方、作業ブランチ同士の結合は自由です（たとえば `fix/` のブランチを `dev/` のブランチへマージして構いません）。

## ブランチ一覧

| ブランチ | 役割 | 保護（直接変更不可） | 親（切り出し元・PR の宛先） | finish での PR |
|---|---|---|---|---|
| `main` | リリース | はい | - | - |
| `develop` | 統合ブランチ | いいえ | `main` | `--pr` で作る |
| `dev/*`（start の既定） | - | いいえ | `develop` | 必ず作る |
| `fix/*` | - | いいえ | `main` | 必ず作る |

## ブランチ関係図

各線がブランチ、丸がコミット、合流が PR によるマージです（パターンのブランチは例）。

```mermaid
%%{init: {"theme":"base","themeVariables":{"background":"#ffffff","lineColor":"#000000","primaryColor":"#ffffff","secondaryColor":"#ffffff","tertiaryColor":"#ffffff","mainBkg":"#ffffff","commitLabelColor":"#000000","commitLabelBackground":"#ffffff","tagLabelColor":"#000000","tagLabelBackground":"#ffffff","tagLabelBorder":"#000000","git0":"#000000","gitInv0":"#ffffff","gitBranchLabel0":"#ffffff","git1":"#000000","gitInv1":"#ffffff","gitBranchLabel1":"#ffffff","git2":"#000000","gitInv2":"#ffffff","gitBranchLabel2":"#ffffff","git3":"#000000","gitInv3":"#ffffff","gitBranchLabel3":"#ffffff","git4":"#000000","gitInv4":"#ffffff","gitBranchLabel4":"#ffffff","git5":"#000000","gitInv5":"#ffffff","gitBranchLabel5":"#ffffff","git6":"#000000","gitInv6":"#ffffff","gitBranchLabel6":"#ffffff","git7":"#000000","gitInv7":"#ffffff","gitBranchLabel7":"#ffffff"},"themeCSS":".arrow{stroke-width:2px !important}.commit{stroke-width:2px !important}.branchLabelBkg{fill:#fff !important;stroke:#000 !important;stroke-width:1.5px !important}.branch-label0{fill:#000 !important}.branch-label1{fill:#000 !important}.branch-label2{fill:#000 !important}.branch-label3{fill:#000 !important}.branch-label4{fill:#000 !important}.branch-label5{fill:#000 !important}.branch-label6{fill:#000 !important}.branch-label7{fill:#000 !important}","gitGraph":{"mainBranchName":"main","showCommitLabel":false}}}%%
gitGraph
  commit
  checkout "main"
  branch "develop"
  checkout "develop"
  commit
  checkout "develop"
  branch "dev/example"
  checkout "dev/example"
  commit
  commit
  checkout "develop"
  merge "dev/example" tag: "PR"
  checkout "main"
  merge "develop" tag: "PR"
  checkout "main"
  branch "fix/example"
  checkout "fix/example"
  commit
  commit
  checkout "main"
  merge "fix/example" tag: "PR"
```

## 手順

1. 作業場所を用意する: `node .branch-manage-workflow/bmw.mjs start <名前>`。短縮名は既定の `dev/*` として扱い（`dev/<名前>`）、別の種類は完全名で指定する（例: `start fix/<名前>`）。リモートにブランチがあればそれを取得して作業を再開し、なければ親の最新から新しく切る
2. `.worktree/<ブランチ名の / を - にした名前>` で作業してコミットする
3. 終える: `node .branch-manage-workflow/bmw.mjs finish`。push し、PR が必須のブランチは親への PR を作ります（PR が任意のブランチは `--pr` を付けたときだけ、PR を作らない種類は push のみ）。最後に worktree とローカルブランチを片付けます（push 済みのため、リモートに残る）
4. 保護されたブランチが親を持つ場合（たとえば `develop` と `main`）、親の変更を取り込む: 作業ブランチを作らず、そのブランチ上で `git merge <親>` → 競合があれば手作業で解消して `git commit` → `git push`。この操作だけはフックが許可します（親の取り込みだけを含む場合に限る）。
