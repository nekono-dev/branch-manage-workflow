# 調査と設計判断

## 概要

既存の worktree 実装はなく、上流の設定解決と既存の ESM スクリプト形式を利用する。外部契約は Git 2.30 以上を想定した公開資料、Node.js 22 の文書および GitHub CLI と GitHub REST の公開資料で確認した。

## 調査記録

| 論点 | 確認内容と設計への反映 |
| --- | --- |
| Git の linked worktree | Git 2.30 の `worktree list --porcelain` は行で区切られ、管理データとブランチは Git が所有する。既に使用中のブランチや登録済みのパスは強制操作なしでは追加できない。最小版で扱える出力形式に絞り、曖昧なパスと登録不整合を拒否する。 [Git worktree 2.30](https://git-scm.com/docs/git-worktree/2.30.0) |
| 無視ファイルと片付け | 追跡状態、無視状態と対象ファイルの実体を別々に確かめる必要がある。ローカルの Git 2.43.0 で一時リポジトリを作り、`info/exclude` で無視した `.env` が porcelain で `!` と表示され、強制オプションなしの `git worktree remove` でも消えることを確認した。片付けでは状態と全ファイルを照合する。 [Git status 2.30](https://git-scm.com/docs/git-status/2.30.1) · [Git ls-files 2.30](https://git-scm.com/docs/git-ls-files/2.30.0) · [Git check-ignore](https://git-scm.com/docs/git-check-ignore) |
| Git の参照更新 | `update-ref` で期待する旧 OID を検証でき、通常 push はブランチの非 fast-forward 更新を拒否する。ローカルの先行・分岐を保持し、Git の参照と明示された送信先を使う。 [Git update-ref 2.30](https://git-scm.com/docs/git-update-ref/2.30.0) · [Git push 2.30](https://git-scm.com/docs/git-push/2.30.0) · [Git remote 2.30](https://git-scm.com/docs/git-remote/2.30.0) |
| PR の照合 | `gh pr list --head` は `owner:branch` の絞り込みに対応しない。REST 一覧の `head`、`base`、`state` と取得結果の両側のリポジトリ・ref・SHA を使う。サーバーで作成済みの可能性がある失敗では同じ一覧から確認する。 [gh pr list](https://cli.github.com/manual/gh_pr_list) · [GitHub REST の PR](https://docs.github.com/en/rest/pulls/pulls?apiVersion=2022-11-28) |
| PR の作成と CLI | `gh api` はホストの明示、標準入力の JSON、ページ走査に対応する。`--slurp` は 2.48 で追加された。GitHub CLI の既存認証を利用して対話を無効化する。 [gh api](https://cli.github.com/manual/gh_api) · [GitHub CLI 2.48 のリリース](https://github.com/cli/cli/discussions/8968) · [gh の環境変数](https://cli.github.com/manual/gh_help_environment) |
| 独立したコピー | Node.js 22 のファイル操作でシンボリックリンクを区別し、排他的に実ファイルを公開できる。ディレクトリの Git 無視規則と物理パスを照合し、元のチェックアウトを作業中に参照するリンクを作らない。 [Node.js 22 のファイル操作](https://nodejs.org/docs/latest-v22.x/api/fs.html) |

## 設計判断

- **状態遷移を共有する範囲**　開始と再開はブランチ・worktree・ローカルファイルの準備を共有し、起点だけを個別に解決する。状態管理は Git 共通ディレクトリの記録で足り、別のサービスを追加しない。
- **Git と GitHub の機能を採用する範囲**　参照更新、worktree と push は Git に委ねる。GitHub の操作は認証済みの `gh api` に一元化し、対話的な PR 作成や認証の実装は省く。
- **データ保持**　変更を強制的に戻す操作を使わず、ファイルの照合と GitHub の確認で完了の境界を決める。PR 元は同一リポジトリに限定し、フォークの経路の追加時に認証、PR 照合、push 宛先を見直す。
- **運用境界**　CLI 同士を排他し、CLI 外から作業先に書き込むプロセスは操作時に止める。異常終了したプロセスのロックを利用者が確認する場合を設計に織り込む。

## 残る検証

Git 2.30 の資料を確認し、手元の Git 2.43.0 で片付け条件を再現した。最低バージョンでの自動検証、失敗注入、実 GitHub の作成・取得は実装タスクに含める。現時点で実 GitHub への書き込みは行っていない。
