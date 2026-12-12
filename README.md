# branch-manage-workflow

コーディングエージェント（Claude Code、Codex）に作業を任せると、`main` への直接コミット、手元で編集中のファイルの書き換え、作業の push 漏れが起こりうる。指示書に「ブランチを切ってから作業する」と書いても、毎回守られるとは限らない。

branch-manage-workflow は、この決まりを仕組みとして強制するツールである。導入すると、エージェントは作業のたびに専用のブランチと作業フォルダを用意し、完了後に push して PR（変更の取り込み依頼）を作成する。`main` を直接変更するコマンドは、実行前に拒否される。利用者の役割は、作業の依頼と、PR の確認およびマージである。

## 1. 概要

使うブランチの構成は、導入時に雛形から選ぶ。標準は gitflow である。`main` はリリース済みの内容を置くブランチ、`develop` は次のリリースに向けて変更を集めるブランチで、どちらも直接は変更しない。通常の作業は `develop` から切った `feature/*` ブランチで行い、PR で `develop` に取り込む。`release/*` と `hotfix/*` は、`main` と `develop` の両方に PR を作成する。`main` だけで運用する構成も選べる（[設定](docs/config.md)）。

作業フォルダは、リポジトリ内の `.worktree/` に別途作成される（git の worktree 機能を使う）。手元のファイルには触れないため、利用者が編集している間も、エージェントは並行して作業できる。

ブランチの操作に使うコマンドは2つである。`start` は作業フォルダを用意し、`finish` は push、PR の作成、作業フォルダの削除を行う。

## 2. 導入

### 2.1 前提条件

- Node.js 18 以上
- git
- GitHub CLI（`gh`。ログイン済みであること）
- GitHub に push できるリポジトリ

### 2.2 インストール

本ツールを clone する必要はない。導入先のリポジトリで次を実行する。

```sh
npx -y github:nekono-dev/branch-manage-workflow install
```

npm を使うリポジトリでは、`--setup npm` を付けると、作業フォルダを作るたびに依存パッケージが導入される。

次のオプションを指定できる。

| オプション | 内容 |
|---|---|
| `--template <雛形>` | ブランチ構成の雛形。`gitflow`（標準）、`oneflow`、`cgflow` から選ぶ |
| `--setup <プリセット>` | 作業フォルダの作成後に実行する依存の導入コマンドを `config.json` に書き込む。`npm` または `pnpm`（beta）。省略時は書き込まない（[設定](docs/config.md)の 3.1 節） |
| `--no-allow-finish` | Claude Code の許可ルール（2.4 節）を追加しない |

### 2.3 配置されたファイルのコミット

配置されたファイルは、コミットして `main` に取り込む。作業フォルダは切り出し元のブランチの内容から作られるため、この手順を省くと作業フォルダに本ツールが含まれない。

```sh
git add .branch-manage-workflow .claude/settings.json .claude/skills/bmw-workflow .codex/hooks.json .agents/skills/bmw-workflow .gitignore docs/branch-rule.md docs/branch-rule_ja.md
git commit -m "branch-manage-workflow を導入"
git push
```

gitflow を選んだ場合は、続けて `develop` を作成する（既にある場合は、上の変更を `develop` にも取り込む）。

```sh
git branch develop main
git push -u origin develop
```

Codex を使う場合は、追加されたフック（コマンドの実行前に割り込む仕組み）を Codex の画面で信頼する操作も必要である。

### 2.4 Claude Code の権限設定

インストーラは、`.claude/settings.json` に次の許可ルールを追加する。

```json
"permissions": { "allow": ["Bash(node .branch-manage-workflow/bmw.mjs finish:*)"] }
```

これにより、Claude Code は `finish`（push と PR の作成）を確認なしで実行する。確認を求める運用にする場合は、`--no-allow-finish` を指定して導入する。このオプションは追加済みのルールを削除しない。また、指定せずに `install` を再実行すると、ルールは追加される。

## 3. 使い方

### 3.1 エージェントに依頼する

「ログイン画面の誤字を直して」のように、通常どおり依頼する。ブランチを指定する必要はない。作業が完了すると PR の URL が報告されるので、GitHub で内容を確認してマージする。本ツールとエージェントはマージしない。

修正が必要な場合は、続けて依頼する。同じブランチで作業が再開し、PR が更新される（マージ済みの場合は新しいブランチになる）。

### 3.2 手作業で利用する

利用者が自分で作業する場合も、同じコマンドを使用できる。

```sh
node .branch-manage-workflow/bmw.mjs start login-typo    # 作業フォルダのパスが表示される
# 作業フォルダに移動して、編集とコミットを行う
node .branch-manage-workflow/bmw.mjs finish login-typo   # 元のフォルダに戻ってから実行する
```

## 4. 制限事項

拒否の対象は、エージェントが実行するコマンドに限られる。利用者がターミナルで行う操作は制限しない。また、コマンドの文字列を解析する簡易な判定であるため、あらゆる書き方を防げるわけではない。確実な保護が必要な場合は、GitHub のブランチ保護を併用する。

## 5. 関連文書

| 文書 | 内容 |
|---|---|
| [設定](docs/config.md) | ブランチ構成の雛形と変更（`.branch-manage-workflow/config.json`） |
| [仕様](docs/reference.md) | コマンドの動作、拒否される操作、トラブルシューティング |
| [ブランチ運用マニュアル](docs/branch-rule_ja.md) | 本リポジトリの現在の運用ルール |
| [開発](docs/development.md) | 本ツールのテスト方法 |
