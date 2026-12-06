# 調査と設計判断

> 旧設計の調査記録。登録手順の提供方法と対象イベントは[現行要件](requirements.md)を参照する。

## 概要

新規配布と既存のクライアント設定への統合を調査した。開発リポジトリの cc-sdd は `.claude/settings.json` と `.codex/hooks.json` の追跡済み設定を持つ。これらは既存設定を保存したまま統合する検証例に使う。

## 調査記録

| 論点 | 確認内容と設計への反映 |
| --- | --- |
| Git の無視規則 | Git 2.43.0 の一時リポジトリと linked worktree で、根に固定した共有 `info/exclude` の規則が双方に適用されること、linked 側の `.gitignore` の否定規則が優先すること、追跡済み設定を `git check-ignore` のみで扱えないことを実測した。最小版に合わせ、`rev-parse --git-path info/exclude` の相対結果は実行時の cwd から解決する。 [Git ignore](https://git-scm.com/docs/gitignore) · [Git rev-parse 2.30](https://git-scm.com/docs/git-rev-parse/2.30.0) |
| Claude Code のレイヤー | `.claude/settings.local.json` はプロジェクトの個人用レイヤー。worktree での起動方法や版に応じ、設定は起点側から読める。`CLAUDE_PROJECT_DIR` はセッション起点に留まる一方、入力 JSON の `cwd` は移動に追従する。設定と実行物の場所の決定を分ける。 [Claude Code の設定](https://code.claude.com/docs/en/settings) · [Claude Code のフック](https://code.claude.com/docs/en/hooks) |
| Claude Code の作成と保持 | 作成フックの絶対パス出力で作業場所を渡す。削除フックがない場合に Git による削除へ移る経路があるため、登録の一組と信頼・動作確認が必要。共存しない環境では共通の起動入口を使う。 [Claude Code の WorktreeRemove](https://code.claude.com/docs/en/hooks#worktreeremove) |
| Codex の設定と信頼 | linked worktree における設定レイヤーは元の checkout の対応する設定を読む場合がある。同じレイヤーに JSON とインライン TOML があると両方が読み込まれ、同一コマンドを複数のソースに置くと重複実行され得る。`/hooks` で定義を確認し承認する。0.172.0 の作業先通知については上流の実機検証を引き継ぐ。 [Codex の設定探索と信頼](https://learn.chatgpt.com/docs/hooks#where-codex-looks-for-hooks) |
| スキル探索 | プロジェクト用の Claude Code は `.claude/skills/`、Codex は `.agents/skills/` を使う。Claude Code には作業先に探索ディレクトリがないと起点へ戻る版があるため、作業先のディレクトリに通常ファイルを配布して探索を検証する。 [Claude Code のスキル](https://code.claude.com/docs/en/skills#choose-where-skills-load) · [Codex のスキル](https://learn.chatgpt.com/docs/build-skills) |
| コピーと完了条件 | 上流はコピーの内容・ファイル型・モードを記録し、完了時に追加・変更・消失を検出する。配布側の更新で稼働中の作業先や状態記録を変更しない。 [作業ライフサイクルの設計](../worktree-lifecycle/design.md) |

## 設計判断

- 配布物、フック入口、スキルは同じ相対配置を採用する。親の実行物やグローバルなリンクへの参照は、作業先での独立利用と整合しない。
- 既存の設定形式に応じた登録素材と、各クライアントの承認 UI を用いる。任意の設定ファイルを自動で再シリアライズする方式を避け、既存設定を利用者が確認してから最小差分で追記できるようにする。
- 入口は各作業コピーの `.branch-manage-workflow/` に一本化する。共有 Git 領域の起動ファイルと実行時の照合（ハッシュ確認）は、改ざん対策までは求めない方針により設けない。
- 更新は作業が空いた時点で元の作業コピーに適用する。導入操作だけの作業記録を独立して保持する。

### 要件5の追加調査

`kiro-spec-design` の軽量調査と設計レビューを適用した。開始・再開・完了は既存の公開 CLI で呼べる。ブランチ判定は登録済みフックが独立して扱う。両クライアントのスキル探索では短いメタデータが参照され、利用時に本文が読み込まれるため、説明は操作名の一文、本文は言語方針・呼び出し・参照に限定する。 [Claude Code のスキル](https://code.claude.com/docs/en/skills#control-who-invokes-a-skill) · [Codex のスキル](https://learn.chatgpt.com/docs/build-skills)

共通原本を使い、クライアント別の指示や CLI の薄いラッパーを増やさない。詳細手順は既存の導入手順を配布一覧に含め、worktree にコピーした実ファイルとして参照する。言語方針は応答の言語を指定する。読込コストは本文と説明欄の短さで抑える設計とし、トークン削減量は未計測とする。

### 設計レビューへの対応

追跡済みの同名ファイルがある場合、ライフサイクルは配布ファイルのコピーを除外する。この場合、作業先でスクリプトが使えないため、利用不可の理由と `verify` を案内する。 [コピー規則](../worktree-lifecycle/design.md)

### Codex のフックコマンドの実機検証（2026-12-06、Codex CLI 0.172.0）

使い捨ての `CODEX_HOME` に `hooks.json` の `PreToolUse` を置き、空白を含むサブディレクトリから `codex exec` で Bash を一回実行した。信頼確認は検証の間だけ省略した。

- `command` はシェルを通り、`$PWD`、`$(git rev-parse --show-toplevel)`、`${VAR:-default}` が展開された。`$PWD` と入力 JSON の `cwd` は実際の作業場所と一致した。
- プロジェクトルートを渡す専用の環境変数はない。フックには `CODEX_HOME`、`CODEX_MANAGED_*`、`PATH` が渡された。
- 未確認: インライン TOML 形式の `command`、終了コード 1 など 2 以外の非ゼロ終了の扱い、他の版。

## 残る検証

Git の共有・優先規則と追跡の差を実測した。設定レイヤーをまたぐ有効な登録数、実クライアントの承認・Bash 経路・Claude Code の保持、元の実行物を退避した状態での実行は実装タスクで検証する。
