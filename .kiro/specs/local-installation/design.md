# 技術設計

> レビュー案。承認状態は [spec.json](spec.json) を参照する。

## 概要

導入 CLI は指定タグの配布物を配置し、同じ版の登録リファレンスを案内する。利用者側のエージェントがリファレンスを読み、対象クライアントにフックを登録する。登録済みフックはイベントが示す作業コピーの実行物を照合して起動する。

## 責務の確定

- **導入 CLI**　配布物とスキルの配置、用途専用の Git 無視規則、配置点検、実行物の照合を扱う。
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
    Installer --> Entry[共有 Git 領域の実行入口と照合記録]
    Reference --> Agent[利用者側のエージェント]
    Agent --> Settings[クライアント設定]
    User[利用者] -->|信頼・承認| Settings
    Settings -->|PreToolUse| Entry
    Original -->|作業 CLI のコピー| Target[管理対象 worktree]
    Entry -->|同じリポジトリの実行物を照合| Original
    Entry -->|同じリポジトリの実行物を照合| Target
~~~

人間が導入した場合は、導入結果に表示されたリファレンスを自分のエージェントに渡して登録を依頼する。エージェントが導入する場合は、同じリファレンスを読んで登録まで進める。対応環境は Linux／macOS、Node.js 22 以降の LTS、Git 2.30 以降、運用時の `gh` 2.48 以降とする。対応するクライアント版とシェル経路は実機検証の結果を導入案内に記録する。

## ファイル構成

| パス | 担当 |
| --- | --- |
| `bin/install-local.mjs`、`test/local-installation/cli.test.mjs` | 導入と点検の入口、操作と結果の検証 |
| `src/local-installation/distribution.json`、`src/local-installation/install-files.mjs`、`test/local-installation/install-files.test.mjs` | 配布一覧、無視規則、配置・所有記録とその検証 |
| `src/local-installation/run-cli.mjs`、`test/local-installation/run-cli.test.mjs` | 作業 CLI とフックで共有する実行入口と照合 |
| `skills/branch-manage-workflow/SKILL.md`、`doc/local-installation.md`、`doc/hook-registration.md` | 共通スキル、導入案内、フック登録リファレンス |
| `test/local-installation/installed-worktree.test.mjs` | 作業コピーの独立動作とクライアント設定との共存 |

| 作業コピー内の配置先 | 内容 |
| --- | --- |
| `/.branch-manage-workflow/` | `bin/worktree-lifecycle.mjs`、`bin/agent-worktree.mjs`、`bin/agent-pre-tool-use.mjs`、`bin/workflow-manual.mjs` と相対依存、所有記録、同じ版の `doc/local-installation.md` と `doc/hook-registration.md` |
| `/.claude/skills/branch-manage-workflow/SKILL.md` または `/.agents/skills/branch-manage-workflow/SKILL.md` | 選択したクライアントのスキル。共通原本を通常ファイルとして配布する |
| `/.branch-manage-workflow.local.json`、`/.worktree/` | 利用者の個人設定とライフサイクルの格納先。導入 CLI が無視規則を配置する |

## 要件の追跡

| 要件 | 対応箇所 |
| --- | --- |
| 1.1, 1.2, 1.3 | 導入 CLI、配布配置 |
| 2.1, 2.2, 2.3 | 導入 CLI、フック登録リファレンス |
| 2.4, 2.5, 2.6 | フック登録リファレンス、実行物の照合、作業操作 |
| 3.1, 3.2, 3.3 | 配布配置、実行物の照合、作業操作 |
| 4.1, 4.2, 4.3 | 導入 CLI、配布配置、実行物の照合 |
| 4.4 | フック登録リファレンス |
| 5.1, 5.2 | 作業操作、フック実行 |

## 導入 CLI

検分したタグを `git clone --branch <tag> --depth 1 <配布元> <取得先>` で取得し、`node <取得先>/bin/install-local.mjs <install|verify> --repo <path> --agent <claude|codex|both>` を実行する。クライアント名はスキルの配置先を選ぶために使う。

- `install` は元の作業コピーに配布物を配置する。成功時は配置結果、共有の実行入口と同梱の登録リファレンスの絶対パスを示す。フック登録の状態は未確認として表示する。
- `verify` は元の作業コピーまたは作業先の配布版と現物の内容、モード、ファイル型、追跡状態、無視判定を読み取りのみで点検する。
- 操作は配置と点検の二つに限る。クライアント設定を参照して登録先を計算したり、登録用設定を生成・書き込みしたりする処理は設けない。

終了 0 は指定操作の成功、2 は引数不備、1 は前提・配置・点検の失敗とする。失敗診断は段階、パス、対応方法と不足した前提を示す。

## 配布配置

- 配布一覧に版、作業とフックの公開入口、モードごとの推移的な依存ファイル、スキル原本、文書を記録する。対象パスを専用ディレクトリに限定し、ソースの相対パスと通常ファイルを確認する。対象側の所有記録は版、相対パス、SHA-256、モードを持つ。
- Git の共通領域と作業コピーを正準化して区別する。共通 `info/exclude` に配布物、個人設定、worktree 格納先、スキル用のルート起点の規則を保持する。既存規則の順序を保ち、事前と配置後に追跡状態と無視判定を確認する。クライアント設定のパスを管理区画に加えない。
- リンク、追跡パス、所有外の現物との衝突を配置前に検出する。導入 CLI 同士は共通 Git 領域で排他し、配置と所有記録を一時ファイルから公開する。中断時は進捗と現物が一致する箇所から再開し、外部から変更されたファイルは保持する。
- `<共通 Git 領域>/branch-manage-workflow/installation/` に、所有者が管理する `run-cli.mjs` と照合記録 `execution-files.json` を置く。照合記録はモードごとに配布版、入口、依存のルート相対パス、サイズ、SHA-256 を持つ。全ファイルの配置と点検が終わった版だけを公開する。
- 変更を伴う導入・更新は元の作業コピーでのみ行い、管理対象 worktree が残っている間は停止する。同じ版の点検は可能とする。作業先のコピーとライフサイクルの照合記録は、その作業先が完了するまで保持する。

## フック登録リファレンス

`doc/hook-registration.md` はソースタグに含める静的文書とし、同じ内容を `.branch-manage-workflow/doc/hook-registration.md` に同梱する。リファレンスは [上流のイベントと入口](../agent-hooks/design.md#ローカル導入への契約) に対応する例を記載する。

| クライアント | 設定候補 | 同期 `PreToolUse` のコマンド |
| --- | --- | --- |
| Claude Code | `.claude/settings.local.json` またはユーザー設定 | `node "<実行入口の絶対パス>" hook claude` |
| Codex | `.codex/hooks.json` またはユーザー設定の JSON・インライン TOML | `node "<実行入口の絶対パス>" hook codex` |

- 各クライアントの `Bash` を対象に独立した定義を一つ置く。エージェントは既存定義と設定レイヤーを確認し、本連携だけを追記または更新する。登録先には追跡外かつ無視対象のプロジェクト設定、またはリポジトリを限定できるユーザー設定を選ぶ。既存 cc-sdd などの定義は保持する。
- 利用者による信頼・承認と必要な再起動の後、元の作業コピーと管理対象 worktree で設定の読み込み元と一回の発火を確認する。同じ設定が両方で有効になるレイヤーを使い、コピー済みの設定を作業先で編集しない。対応形式と承認手順は実機で検証したクライアント版に合わせる。 [Claude Code のフック](https://code.claude.com/docs/en/hooks) · [Codex のフック](https://learn.chatgpt.com/docs/hooks)
- 登録を更新する場合は稼働中の worktree を先に完了し、本連携の定義だけを更新する。発火しない場合は `verify` の配置点検、クライアントでの設定・信頼の確認、イベントと matcher の確認に分けて調べる。

## 実行物の照合

- `run-cli.mjs` は作業 CLI の `agent` と `lifecycle` のほか、登録済みフックの `hook <claude|codex>` を受け付ける。作業 CLI では現在の作業場所、フックでは標準入力 JSON の `cwd` から Git ルートと共通 Git 領域を求め、共有入口の配置先と比較する。
- フックは Git 作業ツリー外、別リポジトリ、対象外ツール、Codex の遠隔実行では上流を起動せず、終了 0 と空の標準出力を返す。入力や Git 参照の不備で確認できない場合は [フックの拒否形式](../agent-hooks/design.md#実行前フック) で点検を案内する。
- 共有側の実行記録から定められた入口と全依存を得る。記録の形式、パスと重複を検証し、現物の追跡状態、祖先の型・リンク、通常ファイル・サイズ・SHA-256 を照合する。成功後はその作業コピーの実行物へ引数と標準入力を渡し、その応答と終了状態を返す。`agent` では起動処理が子プロセスとして呼ぶ作業 CLI と依存も照合する。
- 不一致または欠落の場合は上流を起動しない。作業 CLI 側は対象パスを標準エラーに出して終了 1、フック側は拒否応答を返す。別の作業コピーの実行物や作業先の所有記録による置き換えは行わない。

## 作業操作

`doc/local-installation.md` にタグ、導入前提、個人設定、登録リファレンス、点検、再試行、更新、CLI の直接利用を記載する。スキル本文は `Think in English, output Japanese.`、次の三操作、作業コピー内の `.branch-manage-workflow/doc/local-installation.md` への参照で構成する。人間もスキルも同じ入口を使う。

| 操作 | 実行場所 | 呼び出し |
| --- | --- | --- |
| 開始 | 元の作業コピー | `node "<入口>" agent <claude\|codex> start --prefix <prefix> --name <name>` |
| 再開 | 元の作業コピー | `node "<入口>" agent <claude\|codex> resume --pr <number-or-url>` |
| 完了 | 管理対象 worktree | `node "<入口>" lifecycle complete` |

`<入口>` は導入結果の絶対パス、または現在の作業コピーから `git rev-parse --git-common-dir` で得た共通領域の `branch-manage-workflow/installation/run-cli.mjs` とする。作業場所だけを準備する場合は `lifecycle start` または `lifecycle resume` を使う。

## テスト戦略

- 導入と点検を繰り返し、配布物、スキル、同じ版の文書と Git 無視規則を確認する。クライアント設定、信頼状態、Git インデックスを導入の前後で比較する。失敗注入、無視漏れ、所有外ファイル、稼働中の更新にも同じ比較を行う。
- エージェントによる導入から登録までと、人間の導入後にエージェントが登録する経路を確認する。既存 cc-sdd や Codex のインラインを含む隔離設定で再適用し、一つの定義だけが承認後に発火することと、別リポジトリへの無影響を確認する。
- 実 Git と制御可能な `gh` を使い、開始・再開・完了と、配布元や元の作業コピーの配布物を退避しても作業先のスキル・文書・実行物を使えることを確かめる。
- 作業先の追跡済み同名ファイル、同じサイズの依存差し替え、欠落、リンク、共有記録の不正で上流が起動しないことを確認する。実クライアントでは設定読み込み元と実行物の場所を記録し、両クライアントのシェル経路、空白・非 ASCII のパス、承認後の判定を確かめる。
