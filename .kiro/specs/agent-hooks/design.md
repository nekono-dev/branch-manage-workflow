# 技術設計

> 旧設計。登録の責務と対応する worktree 起動経路の現行範囲は[要件定義](requirements.md)を参照する。

## 概要

Claude Code と Codex の作業場所を共通 CLI の開始・再開結果にそろえる。両エージェントのシェル操作は、渡されたコマンドと実行ディレクトリから共通の判定を呼び出す。

## 責務の確定

### 所有する範囲

- ローカル起動の引数、共通 CLI の入出力の受け渡し、Claude Code の worktree イベント応答。
- 利用者が採用した保護対象への直接操作の判定、対象コマンドの構文、イベントへの拒否応答と案内。

### 対象外

- 設定の解決規則は `workflow-config`、worktree・ローカルファイル・ブランチ・PR の状態管理は `worktree-lifecycle`、配布物の配置とフックの登録・信頼手順は `local-installation` が担当する。
- クライアントの会話再開、クラウド・遠隔実行、端末からの手動操作、ホスティング側の権限制御は対象外とする。

### 許可する依存関係

- 設定読取は `src/workflow-config/load.mjs` の `loadWorkflowConfig({ worktreeRoot })` を使う。
- ブランチや作業場所を変える操作は `bin/worktree-lifecycle.mjs` の `start`、`resume`、`complete` を使う。作業先の決定には CLI の成功 JSON を使う。
- Node.js 標準機能、参照専用の Git 操作、両クライアントの公開フック・CLI インターフェースを使う。

### 再検証の契機

- 設定解決結果、CLI 引数・JSON・作業先の契約、イベントの作業ディレクトリ・拒否形式・削除フォールバックが変わった場合は、該当経路とローカル導入を再検証する。
- 対応クライアント版、フックの入口・登録イベント、配布物の配置規則が変わった場合は、実機互換テストと作業先からの起動を再検証する。

## アーキテクチャ

既存の cc-sdd は両クライアントで `PreToolUse` のハンドラーを持つ。本連携は別ハンドラーとして同期判定を返し、cc-sdd の出力・実行順・設定ファイルの変更に依存しない。Git の判定は両クライアントから共通モジュールに集約する。

~~~mermaid
flowchart LR
    User[ローカル利用者] --> Launch[エージェント起動]
    Launch --> Claude[Claude Code]
    Launch --> Codex[Codex]
    User -->|ネイティブ起動| Claude
    Claude --> WT[Claude worktree フック]
    Launch --> Client[共通 CLI 呼び出し]
    WT --> Client
    Client --> Life[作業 CLI]
    Claude --> Pre[実行前フック]
    Codex --> Pre
    Pre --> Policy[Git 操作判定]
    Policy --> Config[設定解決]
    Policy --> Git[読み取り専用 Git]
~~~

| 項目 | 採用する条件 |
| --- | --- |
| 実行環境 | Unix 系のローカル環境、Node.js 22 以降の LTS、ESM と JSDoc、Git 2.30 以降、Bash 互換のシェル |
| Claude Code | コマンドフックで必要な三イベントを実行し、作業場所の引き渡し、Bash の拒否、削除フォールバックの抑止を実機で確認した CLI ビルド |
| Codex | JSON 入力のトップレベル `cwd` にローカルシェル操作の実効ディレクトリを渡し、Bash の拒否が機能することを実機で確認した CLI ビルド |
| テスト | `node:test`、実 Git と一時作業コピー、制御可能な CLI 代替プロセス、使い捨て設定下の実クライアント |

実機互換テストで確認したクライアントのバージョンとシェル経路を記録し、その範囲を導入対象とする。Codex は `shell_command` と `exec_command` を個別に確認する。両経路はフックで `tool_name: "Bash"` として受け取る。実行場所がセッション側のパスになるビルドは対応対象から外す。判定はローカル運用の補助として提供する。

## ファイル構成

| コンポーネント | 追加パス | 担当 |
| --- | --- | --- |
| Git 操作判定 | `src/agent-hooks/git-policy.mjs`、`test/agent-hooks/git-policy.test.mjs` | コマンド形、対象作業コピーと保護対象の判定 |
| 実行前フック | `bin/agent-pre-tool-use.mjs`、`test/agent-hooks/pre-tool-use.test.mjs` | クライアントイベントと拒否応答 |
| 共通 CLI 呼び出し | `src/agent-hooks/lifecycle-client.mjs`、`test/agent-hooks/lifecycle-client.test.mjs` | 作業 CLI の引数・結果・診断の検証 |
| Claude worktree フック | `bin/claude-worktree-hook.mjs`、`test/agent-hooks/claude-worktree.test.mjs` | 作業場所の引き渡し、終了時の保持 |
| エージェント起動 | `bin/agent-worktree.mjs`、`test/agent-hooks/agent-worktree.test.mjs` | 利用者の引数とクライアント起動 |
| 実クライアント検証 | `test/agent-hooks/native-hooks.test.mjs` | 使い捨てのローカル設定で入出力境界の実機検証 |

## 要件の追跡

| 要件 | 設計の対応箇所 |
| --- | --- |
| 1.1, 1.2, 1.3, 1.4 | エージェント起動、共通 CLI 呼び出し、Claude worktree フック |
| 1.5, 1.6 | Claude worktree フック、ローカル導入への契約 |
| 2.1, 2.2, 2.3, 2.4, 2.5 | Git 操作判定、実行前フック |
| 3.1, 3.2 | Git 操作判定の設定・Git の解決結果 |
| 3.3, 3.4 | 実行前フック、共通 CLI 呼び出し、ローカル導入への契約 |

## コンポーネントとインターフェース

### Git 操作判定

`checkProtectedGit({ cwd, command })` は絶対パスとシェルコマンド文字列を受け取り、`Promise<GitPolicyResult>` を返す。実行コマンドは呼び出さず、Git の参照専用操作と設定の読取で判定する。

~~~typescript
type GitPolicyResult =
  | Readonly<{ kind: 'no-decision' }>
  | Readonly<{
      kind: 'deny';
      code: 'PROTECTED_BRANCH' | 'CONTEXT_UNAVAILABLE' | 'CONFIG_UNAVAILABLE';
      reason: string;
    }>;
~~~

**対象コマンドの形**

| 条件 | 対象 |
| --- | --- |
| シェル構文 | リテラルの単一 `git` コマンド。先頭に `cd <path> &&` を一つ付けられる。単一・二重引用符、空白のバックスラッシュによるエスケープを扱う。二重引用符内の展開や非引用の展開を必要とする語は対象外。 |
| Git の作業場所指定 | `git` のグローバル引数として、サブコマンドの前の `-C <path>` を複数指定できる。他のグローバル引数、環境変数で Git の作業場所・参照・設定を変更する実行形は対象外。 |
| ローカル取り込み | `merge`、`pull`。現在の `HEAD` が指すローカルブランチを対象にする。早送り、squash、pull の rebase、統合の続行も含む。ヘルプ表示、既存統合の `merge --abort` と `merge --quit` は対象外。 |
| 直接 push | 明示的なリモートと一つ以上のリテラル refspec を持つ `push`。宛先が完全な `refs/heads/<branch>`、宛先省略で送信元が完全なローカル `refs/heads/<branch>` または Git でローカルブランチと一意に確認できる短縮名である場合を扱う。先頭 `+` と、リモートの前の `-u`、`--set-upstream`、`-f`、`--force`、`--force-with-lease[=<value>]` を扱う。 |
| 対象外 | 複数コマンド、パイプ、リダイレクト、コメント、コマンド置換、変数展開、シェル・Git エイリアス、絶対パスの別実行ファイル、スクリプト経由。宛先のない既定 push、宛先側の曖昧な短縮名、`--all`・`--mirror`、ワイルドカード、削除、タグだけの push、dry-run、未定義の push オプション、読み取り専用の Git 操作および `gh` は本判定の対象外。 |

- 各語をリテラルとして認識し、シェルに渡さずにコマンド形を特定する。リテラルのテキスト内に現れる `git merge` などはコマンドとして扱わない。複数 refspec では確認できる宛先を全て調べる。タグや曖昧な短縮宛先が同居しても、明示された保護ブランチの拒否は維持する。
- 開始点はクライアントが渡す実行 `cwd`。先頭 `cd` は絶対または `.`・`..` から始まる明示的な相対パスを表す場合に扱う。曖昧な `CDPATH` 検索や、シンボリックリンクと `..` の組み合わせでシェルの論理パスが変わる `cd` は対象外とする。`-C` は Git と同様に入力順で適用し、相対パスはその時点の作業場所から解決する。空の `-C ""` は場所を変えない。
- 確定したディレクトリから `git rev-parse --show-toplevel` で正準ルートを得る。Git 実行時は引数配列を使い、他の作業領域を指す Git 環境変数や Git のデバッグ出力を引き継がない。Git 作業ツリーの不在と実行・アクセス・Git の判定エラーを区別する。ローカル取り込みの現在ブランチは `git symbolic-ref --quiet HEAD` が返す完全な `refs/heads/` から得る。detached HEAD では現在ブランチを対象とする操作を通し、明示 push の判定は行う。
- ルートから `loadWorkflowConfig` を呼び、`protectedBranches` と比較先のブランチ名を完全一致かつ大文字小文字を区別して照合する。判定対象は現在ブランチまたは実際の送信先であり、merge・pull の取り込み元や push の送信元だけの一致は通す。照合先には Git が認めるブランチ名を用いる。
- 非対象コマンド、Git 作業ツリー外、`CONFIG_MISSING` かつ `source: "local"`、保護対象一覧が空の場合は判定を返さない。対象形で作業場所や対象ブランチを正しく読めない場合と、その他の設定解決エラーは確認先を示す拒否結果を返す。配布設定を利用者が採用した状態での `CONFIG_MISSING` は後者に含む。
- 保護対象を検出した場合は操作とブランチを示す。開始は元の作業コピーで `start --prefix <prefix> --name <name>`、PR は管理対象の作業先で `complete` と案内する。理由は定型の短文とし、入力全文、設定本文、認証情報、Git の生ログを含めない。

### 実行前フック

公開入口は `node <toolRoot>/bin/agent-pre-tool-use.mjs <claude|codex>`。同期コマンドフックの標準入力として、各クライアントが送る UTF-8 JSON を一つ読む。

- `hook_event_name: "PreToolUse"`、`tool_name: "Bash"`、`tool_input.command`、トップレベルの絶対パス `cwd` を用いる。Claude の `cwd` はイベント時の作業場所、対応する Codex の `cwd` はローカルツールの実効作業場所とする。Codex では `tool_target_is_remote: true` の呼び出しは対象外とする。`tool_input.workdir`、起動プロセスの cwd、セッション開始時のディレクトリを判定場所の代替に使わない。
- 正常な非対象ツールと `no-decision` は終了コード 0・空の標準出力。判定対象への拒否および判定に必要な Bash 入力の欠落は終了コード 0 と以下の JSON 一つを返す。JSON 自体が不正でイベントを判別できない場合も当該同期フックへの不正入力として同じ拒否形式で返す。

~~~json
{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "deny",
    "permissionDecisionReason": "<短い理由と操作案内>"
  }
}
~~~

Git の読み取りはフックの実行時間内に終わるよう期限を設け、期限超過は実行場所の確認失敗として扱う。クライアント側のフック無効化・未承認や先に発生するタイムアウトは、フックが正常に実行された結果と区別する。実クライアント検証では、拒否後に Git が実行されず、別ハンドラーの記録と通常の承認フローが機能することを確かめる。

### 共通 CLI 呼び出し

`prepareWorktree(input)` は実行元の `cwd` と公開 CLI の `start` または `resume` の引数を受け取る。呼び出し元に隣接する配布物から `bin/worktree-lifecycle.mjs` を解決し、Node.js と引数配列で実行する。結果は操作名、`branch` と `worktreePath` を持つ成功、または診断種別を持つ失敗の判別可能な値とする。成功には終了コード 0、入力と同じ `command`、`ok: true` と実在する正準絶対ディレクトリを要求する。複数の出力、異なる操作名、相対パス、消失した作業先、実行エラーは失敗にする。失敗 JSON の `stage` と `code` は既知の列挙値のみ診断に使う。出力先を推測せず、クライアント起動失敗後の再試行は既存の CLI に委ねる。

### Claude worktree フック

公開入口は `node <toolRoot>/bin/claude-worktree-hook.mjs <create|remove>`。

| 引数・イベント | 契約 |
| --- | --- |
| `create`、`WorktreeCreate` | `cwd` と `name` を標準入力 JSON から取り、起動元が環境変数 `BRANCH_MANAGE_WORKFLOW_PREFIX` で渡したプレフィックスとともに `start` を呼ぶ。成功では標準出力に確認済み絶対パス一行のみを返し終了 0。必須値の欠落・異なるイベント・準備失敗は標準エラーに短い診断を返し終了 1。 |
| `remove`、`WorktreeRemove` | Claude Code から `worktree_path` を受け取る保持用ハンドラー。パス・ブランチ・状態を変更せず終了 0・標準出力なしとする。異常な入力を受けても削除は行わない。Claude のセッション終了や `ExitWorktree` による削除を共通 CLI の完了に接続しない。 |

`WorktreeCreate` を経由して準備した worktree にも上流のコピー規則を適用する。設定が足りないネイティブ worktree 起動は失敗として案内する。既に準備済みの作業場所からは次項の通常起動で入り直せる。

### エージェント起動

公開入口は以下の二形式とする。開始・再開は元の作業コピーから実行する。対象クライアントはローカルで利用可能な `claude` と `codex`。各 CLI に任意の追加引数を転送する機能は対象外とする。

~~~text
node <toolRoot>/bin/agent-worktree.mjs <claude|codex> start --prefix <prefix> --name <name>
node <toolRoot>/bin/agent-worktree.mjs <claude|codex> resume --pr <number-or-url>
~~~

- 両者の起動入口は作業 CLI の `start` または `resume` の成功後、返された作業先を子プロセスの cwd に設定する。Codex には同じパスを `codex --cd <worktreePath>` で渡し、Claude Code は `claude` で通常起動する。
- 承認済みの `WorktreeCreate` と `WorktreeRemove` が有効な Claude Code では、元の作業コピーで `BRANCH_MANAGE_WORKFLOW_PREFIX=<prefix> claude --worktree=<name>` を使うネイティブ開始にも対応する。名前は英数字で始まり英数字、ピリオド、アンダースコア、ハイフンからなる slug とし、作成フックも同じ条件を検査する。ネイティブの PR 指定や別種の分離方式はこの経路の対象外とする。
- 既に準備済みの作業場所で `claude` または `codex` を通常起動する経路では、作業場所を作成するイベントやラッパーを再度呼ばない。
- 子プロセスには引数配列で渡し、標準入出力を接続する。子プロセスの終了状態を呼び出し側へ伝える。引数不足・重複・未知の引数は終了 2、準備失敗とプロセス起動失敗は終了 1 とする。シグナル終了は非 0 を返す。いずれも別ディレクトリで起動し直さず、完了や削除の呼び出しを行わない。

### ローカル導入への契約

| クライアント・イベント | 登録する同期コマンド |
| --- | --- |
| Claude Code `PreToolUse`、matcher `^Bash$` | `node <toolRoot>/bin/agent-pre-tool-use.mjs claude` |
| Codex `PreToolUse`、matcher `^Bash$` | `node <toolRoot>/bin/agent-pre-tool-use.mjs codex` |
| Claude Code `WorktreeCreate`、matcher なし | `node <toolRoot>/bin/claude-worktree-hook.mjs create` |
| Claude Code `WorktreeRemove`、matcher なし | `node <toolRoot>/bin/claude-worktree-hook.mjs remove` |

- Claude の二つの worktree イベントは一組で有効にする。既存の `WorktreeCreate` または `WorktreeRemove` がある場合は、競合を解消するまで本連携の組を有効にしない。削除フックの欠落はクライアントによる削除フォールバックの条件となる。既存の cc-sdd `PreToolUse` 等は保持し、同期の追加ハンドラーとして登録する。Bash の入力を書き換える第三者フックとの組み合わせは本判定の対応範囲外とする。
- `<toolRoot>` は導入側が解決する実行物のルート。起動用の `WorktreeCreate` は起動元、worktree 内で走る実行用フックと完了操作はその worktree の実ファイルから解決する。Claude の `CLAUDE_PROJECT_DIR` は worktree 移動後も起動元を指すことがある。Codex ではフックコマンドのプロセス作業場所と JSON の実行 `cwd` が別になる場合がある。登録コマンドが実行物を探す場所と、JSON から判定対象の設定を探す場所を分ける。
- Claude のネイティブ開始を利用者に提供する前に、作成・保持フックが有効で、ユーザー承認済みの状態で実動作することを確認する。Codex は利用者が対応ビルドでフックをレビュー・承認する。両者の作業用スキルから `node <toolRoot>/bin/worktree-lifecycle.mjs complete [--title <title>] [--body <body>]` を管理対象 worktree 内で呼べる状態にする。結果 JSON と片付け条件は上流の契約を使う。

## テスト戦略

- Git 操作判定では二つの checkout と別々の設定を用い、既定・明示 cwd、引用された `cd`、連続する `-C`、対象ソースと宛先の違い、完全参照、短縮のローカルブランチ、detached HEAD、保護外や空一覧、設定欠落・不正、対象外の構文を確認する。
- 実行前フックでは両クライアントの入力を再現し、同じ拒否 JSON、対象外の空出力、cwd が欠落した場合の案内、遠隔対象、秘密値を出力しないことを確認する。
- 起動とフックの統合では制御可能な作業 CLI とクライアントを用い、正しい引数と絶対 cwd、再利用、作業 CLI 失敗時の起動抑止、終了状態の伝播、保持フックでファイルが残ることを確認する。
- 実クライアント検証では隔離した設定と二つのローカル作業コピーを用いる。Claude は `--worktree` のパス引き渡し、終了後の保持と通常起動での再作成回避を確認する。Codex は利用できる各シェル経路で `workdir` 省略時と明示時にフック JSON の cwd が実際の作業場所と一致することを確認する。両者とも作業先のフック実体を使うこと、別 cc-sdd 互換ハンドラーとの共存、対象コマンドを実行前に拒否することを確認する。
