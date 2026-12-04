# 技術設計

## 概要

各 worktree の個人設定と、利用者が採用した配布設定から、作業ブランチの運用を解決する。作業 CLI とエージェントの Git コマンド判定は同じモジュールを呼び出し、マニュアル生成はその解決結果を Markdown と Mermaid の図に変換する。

## 責務の確定

### この仕様が所有する範囲

- 個人設定と配布設定のファイル名、形式、選択・上書き規則、入力検証、解決結果および診断の契約。
- 解決済み設定からの決定的な Markdown 生成と、標準出力に書き出すマニュアル CLI。

### この仕様の対象外

- `worktree-lifecycle` がブランチ・PR 操作、worktree の作成・再開と設定ファイルのコピーを扱う。
- `agent-hooks` が Git コマンドの判定、拒否の案内とエージェントとの接続を扱う。
- `local-installation` が個人設定を置けるローカル配置、Git の無視設定とツールの導入を扱う。

### 許可する依存関係

- 渡された worktree ルート内の設定ファイル、Node.js 標準機能と、Git の読み取り専用の名前検証。マニュアル CLI でのみ Git の worktree ルート検出を行う。
- Mermaid は生成物の形式として使う。表示は閲覧側の Markdown レンダラーが担う。
- 下流仕様は本仕様が公開するモジュール、型、ファイル名を使う。

### 再検証の契機

- 設定ファイル名や worktree ローカルの読み取り規則の変更時に、導入時の無視設定と作成・再開時のコピーを確認する。
- `protectedBranches` の形式、プレフィックスの照合規則、分岐元、PR 先、エラー契約の変更時に、作業 CLI とフック、マニュアルの期待結果を確認する。
- Node.js または Git の最小バージョンを変更した場合は、導入先での動作を確認する。

## アーキテクチャ

### 既存構成と方針

既存の `.agent-hooks/run-cc-sdd.mjs` は Node.js の ESM を使う。マニュアル CLI から共有モジュールとレンダラーを呼び出す。レンダラーは解決済み設定の型だけを参照し、設定ファイルの読取と検証を共有モジュールに集約する。

```mermaid
flowchart LR
    life[作業CLI] --> config[設定解決]
    hooks[エージェントの判定] --> config
    command[マニュアルCLI] --> config
    command --> render[Markdown生成]
    config --> files[現在のworktreeの設定]
```

### 技術スタック

| 項目 | 選定 | 用途 |
| --- | --- | --- |
| 実行環境 | Node.js 22 以降の LTS、ESM `.mjs` と JSDoc | ファイル読取、JSON、子プロセス、公開型 |
| Git | 2.30 以降 | worktree ルート検出とブランチ名検証 |
| 設定 | UTF-8 JSON | 個人設定とリポジトリ配布値 |
| 出力・テスト | GitHub Flavored Markdown、Mermaid `flowchart`、`node:test` | マニュアルとローカル検証 |

## ファイル構成

| コンポーネント | 追加パス | 役割 |
| --- | --- | --- |
| 設定解決 | `src/workflow-config/load.mjs` | ファイル名定数、読み取り、検証、解決結果と診断 |
| Markdown 生成 | `src/workflow-config/render-manual.mjs` | 解決結果を Markdown と Mermaid に変換 |
| マニュアル CLI | `bin/workflow-manual.mjs` | ルート検出、共有モジュールの呼び出し、入出力と終了コード |
| 設定解決 | `test/workflow-config/load.test.mjs` | 入力形状、優先順位、エラーと worktree ローカルの検証 |
| Markdown 生成 | `test/workflow-config/render-manual.test.mjs` | 出力の内容、順序、図と文字エスケープの検証 |
| マニュアル CLI | `test/workflow-config/manual-cli.test.mjs` | Git 作業ツリーからの実行、標準入出力、終了コードの検証 |

### 利用者のリポジトリに置くファイル

| worktree ルートからの相対パス | 所有者と用途 |
| --- | --- |
| `.branch-manage-workflow.local.json` | 個人設定。リポジトリごとの Git 無視対象とし、作成・再開時に worktree へ同名の実ファイルをコピーする。 |
| `.branch-manage-workflow.defaults.json` | 任意の配布設定。リポジトリ管理者が追跡し、選択時は実行先 worktree にチェックアウトされている版を使う。 |

## システムフロー

1. 作業 CLI とフックは、操作対象のチェックアウトの絶対ルートを渡す。マニュアル CLI は実行ディレクトリに対して `git rev-parse --show-toplevel` を用い、Git が返した現在の worktree のルートを渡す。手動 CLI のルート検出は、別のリポジトリを指定する環境変数 `GIT_DIR`、`GIT_WORK_TREE`、`GIT_COMMON_DIR` の影響を受けないようにする。
2. 設定解決は個人設定を読み込む。`useRepositoryDefaults` が `true` の場合に限って同じルートの配布設定を読み込む。設定ファイルを開く順序は個人設定、配布設定の順とする。
3. 入力を検証して採用した配布値に個人値を重ね、必須項目とプレフィックスの一意性を確認する。PR 先の既定を適用し、正規化した結果を返す。
4. マニュアル CLI は成功時に解決結果をレンダラーへ渡す。失敗時は診断を標準エラーに書き出し、失敗として終了する。

## 要件トレーサビリティ

| 要件 | 設計で対応する箇所 |
| --- | --- |
| 1.1, 1.2, 1.3, 1.4 | 設定解決の入力パスと採用条件、マニュアル CLI のルート検出 |
| 2.1, 2.2, 2.3, 2.4 | 設定解決の上書き規則、無効化、PR 先の決定 |
| 2.5 | 設定解決の公開サービス契約 |
| 3.1, 3.2, 3.3 | 入力検証、解決後の不変条件、エラー契約 |
| 3.4 | 設定解決の失敗結果とマニュアル CLI の入出力 |
| 4.1, 4.2, 4.3, 4.4 | Markdown 生成の出力契約とマニュアル CLI |

## コンポーネントとインターフェース

| コンポーネント | 直接依存 | 公開契約 |
| --- | --- | --- |
| 設定解決 | Node.js 標準機能、Git | `loadWorkflowConfig`、設定ファイル名定数 |
| Markdown 生成 | `ResolvedWorkflowConfig` の型 | `renderWorkflowManual` |
| マニュアル CLI | 設定解決、Markdown 生成、Git | `node <toolRoot>/bin/workflow-manual.mjs` |

### 設定解決

以下は公開契約を表す型表記。実装は ESM と JSDoc を使う。

```typescript
type Workflow = Readonly<{
  prefix: string;
  role: string;
  sourceBranch: string;
  prTarget: string;
}>;

type ResolvedWorkflowConfig = Readonly<{
  protectedBranches: readonly string[];
  workflows: readonly Workflow[];
}>;

type WorkflowConfigError = Readonly<{
  code: 'CONFIG_MISSING' | 'CONFIG_READ_FAILED' | 'INVALID_JSON'
    | 'INVALID_FIELD' | 'MISSING_FIELD' | 'DUPLICATE_VALUE'
    | 'OVERLAPPING_PREFIX' | 'GIT_UNAVAILABLE';
  source: 'local' | 'repository' | 'resolved';
  file: string | null;
  path: string;
  message: string;
}>;

export const LOCAL_CONFIG_FILENAME = '.branch-manage-workflow.local.json';
export const REPOSITORY_DEFAULTS_FILENAME = '.branch-manage-workflow.defaults.json';

export function loadWorkflowConfig(input: Readonly<{ worktreeRoot: string }>): Promise<
  | Readonly<{ ok: true; config: ResolvedWorkflowConfig }>
  | Readonly<{ ok: false; error: WorkflowConfigError }>
>;
```

- 呼び出し側は Git で特定した作業対象の絶対ルートを渡す。作業場所の親、元のチェックアウト、ホーム、他の worktree の設定は探索対象から除外する。
- 読み取り対象はルート直下の通常ファイルとする。シンボリックリンクとその他のファイル種別を読み取りエラーにする。解決のたびに現在のファイルを読み、ツールやフックのプロセス間で結果を保持しない。
- `protectedBranches` の完全一致で直接マージ回避の対象を識別できる。作業ブランチは `branch.startsWith(workflow.prefix)` かつ空でない接尾辞で識別できる。大文字小文字を区別し、曖昧な設定を読み取り時に拒否する。各呼び出し側がブランチの存在・状態と実行する Git 操作を確認する。
- 解決結果は `protectedBranches` をブランチ名順、`workflows` をプレフィックス順に並べる。比較はロケールに依存しない UTF-16 コード単位順とし、各文字列を元の表記で保持する。

### Markdown 生成

- `renderWorkflowManual(config: ResolvedWorkflowConfig): string` は、正規化済みの設定を取り、末尾に改行一つを含む LF の Markdown を返す。時刻、ホスト情報、設定ファイル名・パスを本文に加えない。
- 見出し「ブランチ運用」の下に、プレフィックス、役割、分岐元、PR 先を列とする表と、直接マージを避けるブランチの一覧を載せる。一覧が空の場合は「対象なし」を載せる。
- Mermaid の `flowchart LR` に、最初に `main` のノードを目立つスタイルで定義する。他の実ブランチのノードは分岐元と PR 先を名前で重複排除して定義し、各プレフィックスを `feature/<作業名>` のように命名例のノードで示す。分岐元からプレフィックスへ実線の「分岐」、プレフィックスから PR 先へ点線の「PR」を引く。同一ブランチが分岐元と PR 先を兼ねる場合も両方の矢印を表示する。
- `main` が分岐元と PR 先のいずれにも現れない場合、`main` を独立した基点として残し、「この設定には main と接続する分岐・PR の関係がありません。」と図に添える。
- 図中の識別子は固定の英数字と連番から作り、ユーザー値は引用符付きラベルで使う。Markdown と Mermaid の各文脈で区切り文字、引用符、HTML になり得る文字をエスケープする。GFM 表では文字参照、Mermaid ラベルでは Mermaid の数値実体参照を使い、図中の文字列を構文として解釈させない。

### マニュアル CLI

| 入力 | 挙動 |
| --- | --- |
| `node <toolRoot>/bin/workflow-manual.mjs` | 現在の worktree で設定を解決し、成功時は UTF-8 の Markdown を標準出力に書き、終了コード 0 を返す。保存先は利用者が標準出力のリダイレクトで指定する。 |
| `--help` | 実行場所と標準出力を案内し、終了コード 0 を返す。 |
| 想定外の引数 | 標準エラーに使い方を示し、終了コード 2 を返す。 |
| Git 未導入、Git worktree 外、設定解決失敗または出力失敗 | 標準エラーに診断を出し、終了コード 1 を返す。ルート検出・設定解決に失敗した時点で標準出力は空とする。 |

## データモデル

### 入力フィールド

| 項目 | 個人設定 | 配布設定 | 意味 |
| --- | --- | --- | --- |
| `useRepositoryDefaults` | 省略可能な真偽値 | 指定不可 | `true` で採用する。省略と `false` は個人設定のみを使う。 |
| `protectedBranches` | 省略可能な文字列配列 | 省略可能な文字列配列 | 直接マージを避けるブランチの一覧。個人設定に指定があれば、空の配列も含めて一覧全体を置換する。 |
| `workflows` | 省略可能なオブジェクトの配列 | 省略可能なオブジェクトの配列 | `prefix` ごとに作業ブランチの運用を指定する。 |

- 通常の `workflows` 要素は `prefix` 必須、`role`、`sourceBranch`、`prTarget` は入力段階では省略可能。個人設定のみで `{"prefix":"feature/","disabled":true}` を使える。無効化要素は二項目構成とし、採用した配布値に該当がある場合に取り除く。該当する配布値がない場合は有効な設定を変えない。
- `prefix` は末尾が `/` の名前とし、接尾辞 `example` を追加した値が下記のブランチ名規則を満たす。空の接頭部分は不可。大文字小文字、Unicode 正規化、区切り文字の補正は行わない。
- ブランチ名は `refs/heads/` からの相対名とする。空文字列、先頭が `-` または `refs/` の文字列、`HEAD` と `@` を除外する。改行と制御文字を拒否し、有効性を `git check-ref-format refs/heads/<値>` で確認する。シェルを介さず引数で渡し、参照の存在確認と取得は下流で行う。
- `role` は空白だけの値を除いた単一行の文字列とし、制御文字を含められない。文字列は Unicode の正しい並びを必須とする。型・項目名の検証には暗黙の型変換を使わない。
- UTF-8 JSON を標準パーサーで読む。同一オブジェクト内の同名プロパティには標準パーサーが返した最後の値を適用する。ワークフローは配列とし、同じ入力内で繰り返し指定された `prefix` や同じ一覧内で重複する対象ブランチをエラーにする。
- 採用する各ファイルについてトップレベルと要素ごとの形式・指定値を先に検証する。採用した配布値に個人設定を重ねてから必須項目とプレフィックス間の関係を検証する。

### 上書きと既定

1. 採用した配布設定の各プレフィックスに対し、個人設定の同一プレフィックスの指定済みフィールドを使う。配布値にない個人プレフィックスは追加し、個人設定で無効化したプレフィックスは除く。
2. 解決後は `protectedBranches` と、1 件以上のワークフローを必須にする。各ワークフローには空白だけでない `role` と有効な `sourceBranch` が必要。省略された `prTarget` に解決後の `sourceBranch` を入れる。採用した配布値に明示的な PR 先があり個人設定で分岐元だけを変更した場合は、配布値の PR 先を保持する。
3. 有効なプレフィックスの一方が他方の先頭部分に一致する場合はエラーとする。例えば `feature/` と `feature/urgent/` の同時指定は曖昧になる。

配布設定の例

```json
{
  "protectedBranches": ["main", "develop"],
  "workflows": [
    {"prefix": "feature/", "role": "機能開発", "sourceBranch": "develop"},
    {"prefix": "hotfix/", "role": "緊急修正", "sourceBranch": "main"}
  ]
}
```

個人設定の例

```json
{
  "useRepositoryDefaults": true,
  "workflows": [
    {"prefix": "feature/", "prTarget": "main"},
    {"prefix": "hotfix/", "disabled": true}
  ]
}
```

この例では `feature/` の役割・分岐元を引き継ぎ、PR 先は `main` になる。

## エラー処理

| 診断コード | 条件と診断位置 |
| --- | --- |
| `CONFIG_MISSING` | 個人設定、または採用した配布設定が存在しない。対象ファイルとルート位置を返す。 |
| `CONFIG_READ_FAILED` | ファイル種別やアクセス権などで読み取れない。対象ファイルとルート位置を返す。 |
| `INVALID_JSON` | UTF-8 で読めない、または JSON 構文が不正。対象ファイルとルート位置を返す。 |
| `INVALID_FIELD`、`MISSING_FIELD` | 入力の型、項目名、値の不正、または解決結果の必須項目不足。対象のフィールド位置を返す。 |
| `DUPLICATE_VALUE`、`OVERLAPPING_PREFIX` | 配列の値の重複、または解決結果のプレフィックスの重なり。衝突する両方の項目を診断で示す。 |
| `GIT_UNAVAILABLE` | Git の起動や検証コマンドの実行に必要な環境が使えない。対象フィールドの位置を返す。 |

`path` は JSON Pointer とし、ルートは空文字列。入力の配列要素は 0 起点の位置を使う。統合後の検証ではプレフィックス順に並べた仮の結果の位置を使い、該当プレフィックスと項目名をメッセージで示す。入力ファイルに帰属する場合は `file` に絶対パスを入れ、統合後の不備は `source: "resolved"` と `file: null` で表す。診断にはファイル全文や設定の無関係な値を含めない。正常値と診断を同時に返す部分成功は設けない。

## テスト方針

- 設定解決のユニットテストで、個人設定のみ、採用時の項目単位の優先、空の保護一覧、継承プレフィックスの削除、PR 先の既定と明示値の維持を確認する。
- 設定解決の統合テストで、選択されていない不正な配布設定を読み込まないこと、設定欠落、読み取り不可、壊れた UTF-8 と JSON、不明な項目、重複・重なるプレフィックス、無効なブランチ名を診断することを確認する。
- マニュアル生成のユニットテストで、`main` の強調表示、接続なしの説明、二種類の矢印、表と空一覧、記号を含む役割・名前のエスケープ、同一設定の出力一致を確認する。実装検証では fixture の Markdown と図が Mermaid 対応レンダラーで読めることを確認する。
- 実際の Git リポジトリと linked worktree で、サブディレクトリからマニュアル CLI を実行して現在の worktree に置いたファイルが選ばれること、親作業コピーにだけある設定を採用しないこと、診断時に Markdown を出さないことを確認する。
