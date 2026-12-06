# 技術設計

> レビュー案。承認状態は [spec.json](spec.json) を参照する。

## 概要

導入 CLI は指定タグの配布物を配置し、同じ版の登録リファレンスを案内する。利用者側のエージェントがリファレンスを読み、対象クライアントにフックを登録する。登録済みフックと作業 CLI は、各作業コピーの `.branch-manage-workflow/` にあるスクリプトを直接起動する。

## 責務の確定

- **導入 CLI**　配布物とスキルの配置、用途専用の Git 無視規則、配置点検を扱う。スクリプトは作業前に導入 CLI が `.branch-manage-workflow/` へ配置する。
- **登録リファレンス**　設定レイヤーの選び方、フック定義、再適用・更新、利用者による信頼・承認と発火確認を記載する。設定先を選び編集するのは利用者側のエージェントとする。
- **上流との境界**　作業状態、ローカルファイルのコピーと片付けは `worktree-lifecycle`、フックの判定と出力は `agent-hooks`、運用設定と運用マニュアルは `workflow-config` が扱う。
- **再検証の契機**　公開入口・引数・イベント入力、コピー規則、クライアントの設定探索や信頼手順の変更時に該当経路を再検証する。

## アーキテクチャ

~~~mermaid
flowchart LR
    Release[指定タグ] --> Installer[導入 CLI]
    Release --> Reference[doc/ の登録リファレンス]
    Installer -->|同梱して場所を表示| Reference
    Installer --> Original[元の作業コピー]
    Installer --> Entry[".branch-manage-workflow/ のスクリプト（Git 無視）"]
    Reference --> Agent[利用者側のエージェント]
    Agent --> Settings[クライアント設定]
    User[利用者] -->|信頼・承認| Settings
    Settings -->|PreToolUse| Entry
    Original -->|スクリプトのコピー| Target[管理対象 worktree]
    Target --> TargetEntry[".branch-manage-workflow/ のコピー"]
    Settings -->|PreToolUse| TargetEntry
~~~

人間が導入した場合は、導入結果に表示されたリファレンスを自分のエージェントに渡して登録を依頼する。エージェントが導入する場合は、同じリファレンスを読んで登録まで進める。対応環境は Linux／macOS、Node.js 22 以降の LTS、Git 2.30 以降、運用時の `gh` 2.48 以降とする。対応するクライアント版とシェル経路は実機検証の結果を導入案内に記録する。

## ファイル構成

| パス | 担当 |
| --- | --- |
| `bin/install-local.mjs`、`test/local-installation/cli.test.mjs` | 導入と点検の入口、操作と結果の検証 |
| `src/local-installation/distribution.json`、`src/local-installation/install-files.mjs`、`test/local-installation/install-files.test.mjs` | 配布一覧、無視規則、配置・所有記録とその検証 |
| `skills/branch-manage-workflow/SKILL.md`、`doc/local-installation.md`、`doc/hook-registration.md` | 共通スキル、導入案内、フック登録リファレンス |
| `test/local-installation/installed-worktree.test.mjs` | 作業コピーの独立動作とクライアント設定との共存 |

| 作業コピー内の配置先 | 内容 |
| --- | --- |
| `/.branch-manage-workflow/` | 入口のスクリプト置き場。導入 CLI が作業前に配置し、`.git/info/exclude` で Git の無視対象にする。`bin/worktree-lifecycle.mjs`、`bin/agent-worktree.mjs`、`bin/agent-pre-tool-use.mjs`、`bin/workflow-manual.mjs` と相対依存、所有記録、同じ版の `doc/local-installation.md` と `doc/hook-registration.md` |
| `/.claude/skills/branch-manage-workflow/SKILL.md` または `/.agents/skills/branch-manage-workflow/SKILL.md` | 選択したクライアントのスキル。共通原本を通常ファイルとして配布する |
| `/.branch-manage-workflow.local.json`、`/.worktree/` | 利用者の個人設定とライフサイクルの格納先。導入 CLI が無視規則を配置する |

## 要件の追跡

| 要件 | 対応箇所 |
| --- | --- |
| 1.1, 1.2, 1.3 | 導入 CLI、配布配置 |
| 2.1, 2.2, 2.3 | 導入 CLI、フック登録リファレンス |
| 2.4, 2.5, 2.6 | フック登録リファレンス、実行入口、作業操作 |
| 3.1, 3.2, 3.3 | 配布配置、実行入口、作業操作 |
| 4.1, 4.2, 4.3 | 導入 CLI、配布配置、実行入口 |
| 4.4 | フック登録リファレンス |
| 5.1, 5.2 | 作業操作、フック実行 |

## 導入 CLI

検分したタグを `git clone --branch <tag> --depth 1 <配布元> <取得先>` で取得し、`node <取得先>/bin/install-local.mjs <install|verify> --repo <path> --agent <claude|codex|both>` を実行する。クライアント名はスキルの配置先を選ぶために使う。

- `install` は元の作業コピーに配布物を配置する。成功時は配置結果、`.branch-manage-workflow/bin/` の入口と同梱の登録リファレンスの絶対パスを示す。フック登録の状態は未確認として表示する。
- `verify` は元の作業コピーまたは作業先の配布版と現物の内容、モード、ファイル型、追跡状態、無視判定を読み取りのみで点検する。
- 操作は配置と点検の二つに限る。クライアント設定を参照して登録先を計算したり、登録用設定を生成・書き込みしたりする処理は設けない。

終了 0 は指定操作の成功、2 は引数不備、1 は前提・配置・点検の失敗とする。失敗診断は段階、パス、対応方法と不足した前提を示す。

## 配布配置

- 配布一覧に版、作業とフックの公開入口、モードごとの推移的な依存ファイル、スキル原本、文書を記録する。対象パスを専用ディレクトリに限定し、ソースの相対パスと通常ファイルを確認する。対象側の所有記録は版、相対パス、SHA-256、モードを持つ。
- Git の共通領域と作業コピーを正準化して区別する。共通 `info/exclude` に配布物、個人設定、worktree 格納先、スキル用のルート起点の規則を保持する。既存規則の順序を保ち、事前と配置後に追跡状態と無視判定を確認する。クライアント設定のパスを管理区画に加えない。
- リンク、追跡パス、所有外の現物との衝突を配置前に検出する。導入 CLI 同士は共通 Git 領域で排他し、配置と所有記録を一時ファイルから公開する。中断時は進捗と現物が一致する箇所から再開し、外部から変更されたファイルは保持する。
- スクリプトの入口は `.branch-manage-workflow/` に一本化する。共有 Git 領域に起動ファイルや照合記録は置かず、実行時にスクリプトの内容検証（ハッシュ照合など）も行わない。配置と所有記録の点検は導入 CLI の `verify` が担う。全ファイルの配置が終わった版だけを公開する。
- 変更を伴う導入・更新は元の作業コピーでのみ行い、管理対象 worktree が残っている間は停止する。同じ版の点検は可能とする。作業先のコピーとライフサイクルの記録は、その作業先が完了するまで保持する。

## フック登録リファレンス

`doc/hook-registration.md` はソースタグに含める静的文書とし、同じ内容を `.branch-manage-workflow/doc/hook-registration.md` に同梱する。リファレンスは [上流のイベントと入口](../agent-hooks/design.md#ローカル導入への契約) に対応する例を記載する。

| クライアント | 設定候補 | 同期 `PreToolUse` のコマンド |
| --- | --- | --- |
| Claude Code | `.claude/settings.local.json` またはユーザー設定 | `node "$CLAUDE_PROJECT_DIR/.branch-manage-workflow/bin/agent-pre-tool-use.mjs" claude`（ルートはクライアントが渡す変数で自己解決する） |
| Codex | `.codex/hooks.json` またはユーザー設定の JSON・インライン TOML | `node "$(git rev-parse --show-toplevel)/.branch-manage-workflow/bin/agent-pre-tool-use.mjs" codex`（Codex 0.172.0 には、プロジェクトルートを渡す専用の変数がないため、Git で自己解決する） |

- 各クライアントの `Bash` を対象に独立した定義を一つ置く。エージェントは既存定義と設定レイヤーを確認し、本連携だけを追記または更新する。登録先には追跡外かつ無視対象のプロジェクト設定、またはリポジトリを限定できるユーザー設定を選ぶ。既存 cc-sdd などの定義は保持する。
- 利用者による信頼・承認と必要な再起動の後、元の作業コピーと管理対象 worktree で設定の読み込み元と一回の発火を確認する。同じ設定が両方で有効になるレイヤーを使い、コピー済みの設定を作業先で編集しない。対応形式と承認手順は実機で検証したクライアント版に合わせる。 [Claude Code のフック](https://code.claude.com/docs/en/hooks) · [Codex のフック](https://learn.chatgpt.com/docs/hooks)
- 登録を更新する場合は稼働中の worktree を先に完了し、本連携の定義だけを更新する。発火しない場合は `verify` の配置点検、クライアントでの設定・信頼の確認、イベントと matcher の確認に分けて調べる。

## 実行入口

- 作業 CLI とフックは、`.branch-manage-workflow/bin/` のスクリプトを直接実行する。作業コピーのルートは、絶対パスを固定せず、各エージェントが実行時に自己解決する。Claude Code はクライアントが渡す `$CLAUDE_PROJECT_DIR`、Codex は実行場所から `git rev-parse --show-toplevel` で求める。Codex 0.172.0 では、`hooks.json` の `command` がシェル（`$SHELL` または `/bin/sh`）を通って実行され、`$(...)` が展開されることを実機で確認した。他の版や定義形式（インライン TOML）は、登録リファレンスの作成時に実機で確認した範囲だけを記載する。
- 自己解決したルートが元の作業コピーでも管理対象 worktree でも、その作業コピー自身のスクリプトを指すことを実機で確認する。セッションの起点がサブディレクトリでも同じ結果になること、起点の変数が worktree 外を指す起動形を対応外とすることを含める。
- フックのスクリプトは Git 作業ツリー外、別リポジトリ、対象外ツール、Codex の遠隔実行では何も返さず終了 0 とする。入力や Git 参照の不備で確認できない場合は [フックの拒否形式](../agent-hooks/design.md#実行前フック) で点検を案内する。
- 実行時にスクリプトの改ざんや差し替えを検出する仕組みは設けない。
- スクリプト自体が無いとフックは起動できず、拒否も返せない（Claude Code では終了コード 1 は拒否にならない）。このため欠落は起動前に検出する。`agent-worktree.mjs` の `start`・`resume` は、準備した作業先に `.branch-manage-workflow/bin/` の必要なスクリプトがコピーされているか確認し、欠けていればエージェントを起動せず、利用不可の理由と導入 CLI の `verify` を案内して終了 1 とする。元の作業コピーのスクリプトへ戻って実行しない。
- スキルや登録リファレンスには、登録後の最初の確認として `verify` を実行し、欠落を先に解消する手順を記載する。作業 CLI を単独で使う場合の完了入口も、作業先のスクリプトが無ければ同様に案内して止まる。

## 作業操作

`doc/local-installation.md` にタグ、導入前提、個人設定、登録リファレンス、点検、再試行、更新、CLI の直接利用を記載する。スキル本文は `Think in English, output Japanese.`、次の三操作、作業コピー内の `.branch-manage-workflow/doc/local-installation.md` への参照で構成する。人間もスキルも同じ入口を使う。

| 操作 | 実行場所 | 呼び出し |
| --- | --- | --- |
| 開始 | 元の作業コピー | `node "<入口>/agent-worktree.mjs" <claude\|codex> start --prefix <prefix> --name <name>` |
| 再開 | 元の作業コピー | `node "<入口>/agent-worktree.mjs" <claude\|codex> resume --pr <number-or-url>` |
| 完了 | 管理対象 worktree | `node "<入口>/worktree-lifecycle.mjs" complete` |

`<入口>` は現在の作業コピーの `.branch-manage-workflow/bin/` 配下の該当スクリプトとする（開始・再開は `agent-worktree.mjs`、完了は `worktree-lifecycle.mjs`）。作業場所だけを準備する場合は `lifecycle start` または `lifecycle resume` を使う。

## テスト戦略

- 導入と点検を繰り返し、配布物、スキル、同じ版の文書と Git 無視規則を確認する。クライアント設定、信頼状態、Git インデックスを導入の前後で比較する。失敗注入、無視漏れ、所有外ファイル、稼働中の更新にも同じ比較を行う。
- エージェントによる導入から登録までと、人間の導入後にエージェントが登録する経路を確認する。既存 cc-sdd や Codex のインラインを含む隔離設定で再適用し、一つの定義だけが承認後に発火することと、別リポジトリへの無影響を確認する。
- 実 Git と制御可能な `gh` を使い、開始・再開・完了と、配布元や元の作業コピーの配布物を退避しても作業先のスキル・文書・実行物を使えることを確かめる。
- 作業先の追跡済み同名ファイルや欠落で、エージェントが起動されず、利用不可の理由と `verify` の案内が出ることを確認する。元の作業コピーと管理対象 worktree、サブディレクトリ起点、空白・非 ASCII のパスで、自己解決したルートが自分のスクリプトを指すことを確かめる。実クライアントでは設定読み込み元と実行物の場所を記録し、両クライアントのシェル経路、空白・非 ASCII のパス、承認後の判定を確かめる。
