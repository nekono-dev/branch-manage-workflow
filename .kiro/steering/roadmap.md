# ロードマップ

## 概要

`branch-manage-workflow` は、Claude Code と Codex で同じブランチ運用を使うためのローカルツールとする。ユーザーが選んだ設定に従い、指定プレフィックスの作業ブランチを `.worktree/` 配下で運用する。エージェントを使わないメンバーには、同じ設定からプレフィックスの役割と `main` を軸にしたブランチ関係図を配布できるようにする。

## 採用方針

- **採用** — 開始・完了・再開を共通 CLI に集約し、エージェント固有の起動と Git コマンド判定の入出力を薄いアダプターで扱う。
- **理由** — エージェント間でブランチ命名、PR 作成、片付け、再開の挙動を揃えられる。手動でも同じ CLI を使用できる。
- **比較した案** — フック中心の自動化はセッション切り替えに製品ごとの差が出る。手動の CLI 操作を中心にすると、エージェントが通常の作業中に指定フローへ移るための導線が弱くなる。

## スコープ

- 個人設定と、利用者が任意で採用するリポジトリ配布用の設定値。
- 設定ブランチへの直接マージを招くエージェントの Git コマンドの拒否と、共通 CLI への短い案内。
- 作業ブランチと worktree の作成、運用に必要なローカルファイルの選択的なコピー、GitHub PR の作成、片付け、PR 元のリモートブランチからの再開。
- 設定からの Markdown マニュアル生成と、配布先のリポジトリにツールのコードを追跡ファイルとして追加せずに使えるローカル導入。

## 制約

- ブランチ運用を決めるのは利用者。リポジトリが配布する設定は選択可能な初期値とする。
- 作業中に使うスキルや環境ファイルは worktree に実体を配置し、元の作業コピーや親ディレクトリの作業ファイルに依存しない。Git の linked worktree が用いる共通の参照や管理データは Git に委ねる。
- 完了コマンドは GitHub PR の作成または同じ比較元・比較先の PR の確認を済ませてから worktree を片付ける。
- 初期の連携対象はローカルの Claude Code と Codex、および GitHub の PR。CLI の実装言語と具体的な対応バージョンは設計で決める。
- 両クライアントで共通の CLI から作業を開始・再開し、判定は各クライアントの `PreToolUse` 一つに集約する。GitHub 側のブランチ保護は利用者の管理範囲とする。
- 導入 CLI はフックの実行物を配置し、同じ配布版の `doc/` にある登録リファレンスを案内する。対象クライアントの設定にフックを登録するのは利用者側のエージェントとし、信頼と承認は利用者が行う。
- フックはイベントの入出力を扱い、判定・起動前照合・作業操作の各ロジックはそれぞれ共通化する。入口や中継スクリプトを増やす提案には固有の責務が必要。行数の短縮より、軽量で明快な処理を優先する。

## 分割方針

設定とマニュアルを最初に揃える。worktree と PR は失敗時の状態や再試行の責務を共有するため一つにまとめる。エージェント連携は共通 CLI が定めた操作を呼び出し、導入はツールとスキルの配置とフック登録リファレンスを扱う。設定の解決結果、worktree の起動先、拒否理由と案内、導入先パスとフックの公開入口を仕様間の接点として扱う。

## Specs (dependency order)

- [x] workflow-config -- 個人設定と配布用初期値を解決し、役割とブランチ関係を Markdown に生成する。 Dependencies: none
- [x] worktree-lifecycle -- 作業ブランチと worktree の開始、GitHub PR 作成と片付け、PR ブランチからの再開を共通 CLI で提供する。 Dependencies: workflow-config
- [x] agent-hooks -- Claude Code と Codex の作業開始を共通 CLI につなぎ、直接マージを招く Git コマンドを拒否する。 Dependencies: workflow-config, worktree-lifecycle
- [x] local-installation -- ツールとスキルを無視対象に配置し、利用者側のエージェント向けに `doc/` でフック登録手順を提供する。 Dependencies: workflow-config, worktree-lifecycle, agent-hooks

## 技術上の確認事項

- 両クライアントを共通 CLI から worktree 内で起動する。各クライアントのコマンド実行前フックは、対象のシェル操作を `PreToolUse` で判定する。 [Claude Code フック](https://code.claude.com/docs/en/hooks) · [Codex フック](https://learn.chatgpt.com/docs/hooks)
- 一時リポジトリで、指定分岐元からの worktree 作成、無視ファイルをコピーした状態での無視判定、リモートへの push、片付けと同じブランチの再作成を確認した。PR 比較元・比較先の指定には GitHub CLI の機能が使える。PR 作成とエージェント起動の実動作は各仕様で検証する。 [Git worktree](https://git-scm.com/docs/git-worktree) · [GitHub CLI の PR 作成](https://cli.github.com/manual/gh_pr_create)
