# branch-manage-workflow

指定プレフィックス（既定 `dev/`）の作業ブランチを `.worktree/` 配下で運用し、PR 作成と片付けまでを共通 CLI で行う小さなツール。

## 導入

**前提**: Node.js 18 以上、git、GitHub CLI（`gh`。`finish` の PR 作成に必要）。

クローンは不要。導入先のリポジトリで次を実行する。

```sh
cd <導入先リポジトリ>
npx -y github:nekono-dev/branch-manage-workflow install
```

- 導入先を別の場所にする場合は末尾にパスを付ける（`... install <導入先リポジトリ>`）。
- 更新も同じコマンド。スクリプトとフックを最新にし、`config.json` は上書きしない。
- 導入・更新のたびに、配備先の `config.json` から運用マニュアルを `docs/BRANCHES.md` に生成する（設定が不正な場合はマニュアルの生成だけ skipped になる）。設定を変えたら `install` を再実行すると更新される。出力先は `config.json` の `manualFile`（リポジトリ内の相対パス）で変えられる。単発で出すときは `manual --out <ファイル>` を使う。
- 版を固定したい場合は `github:nekono-dev/branch-manage-workflow#<タグまたはコミット>` とする。
- 導入と更新は `npx` で行う。配備先の `.branch-manage-workflow/bmw.mjs` から `install` を実行しても、スクリプトは更新されない。

- `.branch-manage-workflow/` に `bmw.mjs` などを配備し、`.claude/settings.json` と `.codex/hooks.json` に PreToolUse フックを**追加**する（既存設定は保持、再実行しても重複しない。パス変更時のみ更新）。
- フックは `node "$(git rev-parse --show-toplevel)/.branch-manage-workflow/bmw.mjs" hook` を呼ぶ（リポジトリ相対。worktree でも同じ形で解決される）。
- **配備物とフック設定はコミットして `main` に入れる**。`start` は `origin/main` から worktree を作るため、`main` に無いと worktree にスクリプトが存在しない。
- Node.js が見つからない環境では、フックは終了コード 2 で Bash 実行を止め、`node not found: bmw hook disabled` と表示する（フックが静かに無効化されるのを避けるため）。Node.js を入れれば解消する。
- Codex はフックの信頼承認を手動で行う。

## 設定（`.branch-manage-workflow/config.json`）

`install` が既定値で作成する（既存の設定は上書きしない）。**チームで共有するためコミットする。**

```json
{
  "bases": {
    "develop": { "role": "統合ブランチ", "mergesTo": "main", "prefix": "dev/" },
    "main": { "role": "リリース", "prefix": "fix/" }
  },
  "defaultBase": "develop"
}
```

`bases` は `["develop", "main"]` のような名前の配列でも書ける（役割と反映先は省略され、すべて軸として扱い、接頭辞は `dev/`）。

- `bases`: 起点にできるブランチ。`role` は説明、`mergesTo` は反映先（PR でマージされる先）で、ブランチ関係図に使う。反映先を持たないブランチが軸（`main` など）。ここに無い起点は `start` が拒否する。フックはこの全ブランチへの直接の merge / commit / push を拒否する。
- `manualFile`: `install` が生成するマニュアルの出力先。省略すると `docs/BRANCHES.md`。
- `defaultBase`: `--base` 省略時の起点（省略すると `bases` の先頭）。
- `prefix`（`bases` の各要素）: その起点から切る作業ブランチの接頭辞。省略すると `dev/`。接頭辞は起点ごとにここで決める（トップレベルの `prefix` は廃止。残っているとエラーで案内する）。上の例では `develop` からは `dev/*`、`main` からは `fix/*` だけを切れる。
- `start <名前> --base main` は `fix/<名前>` を作る。`resume <名前>` は `--base` がなければ、各起点の接頭辞のうちリモートに存在するブランチを選ぶ（複数あれば `--base` を求める）。
- 起点は `start` 時に `git config branch.<ブランチ>.bmw-base` へ記録され、`finish` はそれを PR の比較先にする。`resume` は既存 PR の比較先から復元する。

## 使い方（最小の核）

以下は導入先リポジトリでの使い方。

```sh
node .branch-manage-workflow/bmw.mjs start <名前> [--base <起点>]   # origin/<起点> （省略時は defaultBase）から dev/<名前> を作り .worktree/<名前> に worktree を作成
# 元の作業コピーの Git 無視ファイル（.env 等）は worktree にコピーされる（node_modules・.worktree は除外）
node .branch-manage-workflow/bmw.mjs finish [名前]   # push → 記録した起点への GitHub PR 作成（既存PRなら再利用）→ worktree を片付け
node .branch-manage-workflow/bmw.mjs resume <名前>   # PR 元の dev/<名前> をリモートから取得して worktree を再作成
node --test test/*.test.mjs      # テスト（ツール本体のリポジトリで実行）
```

## マニュアル生成

```sh
node .branch-manage-workflow/bmw.mjs manual                    # 標準出力へ
node .branch-manage-workflow/bmw.mjs manual --out docs/branches.md   # ファイルへ保存（エージェントを使わないメンバーへ配布）
```

設定から、起点ブランチの表（役割・接頭辞・反映先）、ブランチ関係図（Mermaid の gitGraph。色を使わない黒の細線で、線がブランチ、丸がコミット、合流が PR によるマージ）、start/finish の手順を日本語で出力する。GitHub 上でそのまま図として描画される。

PreToolUse フックは次を拒否して start/finish を案内する。

- 起点ブランチ（設定の `bases`）への直接の merge / commit / cherry-pick / push、および `gh pr merge`
- 起点の接頭辞に反するブランチ作成（`git checkout -b` / `git switch -c` / `git branch` / `git worktree add -b`）。例: `main` から `dev/x` を切る、`develop` から `fix/x` を切る。起点以外から作るブランチは対象外。

例外として、`mergesTo` を持つ起点（例: `develop`）が反映先（例: `main`）を取り込む操作は止めない。起点上で `git merge main`（`origin/main` 可）→ 競合があればエージェントが手作業で解消 → `git commit` → `git push` と進める。許可するのは、反映先のマージ（`--continue` / `--abort` 含む）、マージ中のコミット、反映先の取り込みだけを含む状態での、その起点自身への強制でない push のみ。ほかの変更を混ぜたコミットがある状態や `--force` は拒否される。

作業ブランチ同士の結合は止めない。`fix/` のブランチを `dev/` のブランチへマージする、`dev/` のブランチから `fix/` のブランチを切る、といった操作は許可される（フックが見るのは起点ブランチへの直接の変更と、起点から切るブランチの名前だけ）。Codex ではフックの信頼承認が別途必要。

必要なもの: Node.js、git、GitHub CLI(`gh`)。
