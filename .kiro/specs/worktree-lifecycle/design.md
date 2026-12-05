# 技術設計

## 概要

一つの Node.js CLI が開始・完了・再開の状態遷移を実行し、Git が参照と worktree を管理する。GitHub の PR は GitHub CLI を通じて取得・作成する。

## 責務の確定

- **この仕様が所有する範囲**　CLI 契約、worktree とブランチの状態遷移、無視ファイルの複製・照合、同じ PR の識別および作業保持。
- **隣接仕様の範囲**　`workflow-config` は設定解決、`local-installation` は実行物の配置・無視登録・フック登録リファレンス、`agent-hooks` は起動と出力の受け渡しを扱う。
- **許可する依存関係**　Node.js 標準機能、Git、GitHub CLI、`src/workflow-config/load.mjs` の `loadWorkflowConfig({worktreeRoot})` とファイル名定数。GitHub REST の読み書きは `gh api` に集約する。
- **再検証の契機**　CLI の引数・結果・終了状態、worktree のルートとツール相対配置、設定の型とファイル名、Git／gh の最低バージョン、PR の同一性規則を変更する場合は、該当する下流の導入・呼び出し契約を再検証する。

## アーキテクチャ

~~~mermaid
flowchart LR
    Caller[利用者とエージェント] --> Cli[CLI]
    Cli --> Lifecycle[状態遷移]
    Lifecycle --> Git[Git 作業場所]
    Lifecycle --> Files[ローカルファイル]
    Lifecycle --> Pulls[GitHub PR]
    Lifecycle --> Config[運用設定]
~~~

CLI は状態遷移のみを呼び出す。状態遷移は Git 作業場所、ローカルファイル、GitHub PR および上流の設定解決を合成する。ローカルファイルは Git 作業場所の読み取り操作を利用し、ほかの各コンポーネントは互いを呼び出さない。

| 対象 | 前提 |
| --- | --- |
| 実行環境 | Node.js 22 以降の LTS、ESM .mjs、JSDoc、Linux／macOS のローカルファイルシステム |
| Git | 2.30 以降、非 bare リポジトリ、使える `origin` と Git の資格情報 |
| GitHub | 同じ GitHub.com リポジトリ内の PR、`gh` 2.48 以降、当該リポジトリの PR を操作できる既存の資格情報 |
| テスト | `node:test`、一時 Git リポジトリと bare リモート、GitHub CLI の制御可能な代替プロセス |

## ファイル構成

| コンポーネント | 追加パス | 責務 |
| --- | --- | --- |
| CLI | `bin/worktree-lifecycle.mjs`、`test/worktree-lifecycle/cli.test.mjs` | 引数、JSON、終了コードと呼び出し契約の検証 |
| 状態遷移 | `src/worktree-lifecycle/lifecycle.mjs`、`test/worktree-lifecycle/lifecycle.test.mjs` | 設定解決、順序、ロック、状態記録、失敗注入と統合検証 |
| Git 作業場所 | `src/worktree-lifecycle/git.mjs`、`test/worktree-lifecycle/git.test.mjs` | リポジトリ、参照、worktree、Git の状態と統合検証 |
| ローカルファイル | `src/worktree-lifecycle/local-files.mjs`、`test/worktree-lifecycle/local-files.test.mjs` | コピー、記録照合、片付け前のファイル検査 |
| GitHub PR | `src/worktree-lifecycle/github.mjs`、`test/worktree-lifecycle/github.test.mjs` | リモート同定、PR API、同一性照合とエラー検証 |

## 操作の流れ

~~~mermaid
flowchart TD
    Start[開始] --> Prepare[作業場所を準備]
    Resume[再開] --> Prepare
    Prepare --> Ready[準備済み]
    Ready --> Draft[完了前検査と push]
    Draft --> Pr[同じ PR を確認]
    Pr --> Cleanup[片付け前の再検査]
    Cleanup --> Done[片付け完了]
    Draft --> Keep[現在の作業場所を保持]
    Pr --> Keep
    Cleanup --> Keep
    Keep --> Draft
~~~

## 要件の追跡

| 要件 | 対応 | 契約と検証 |
| --- | --- | --- |
| 1.1, 1.2, 1.3, 1.4 | 状態遷移、Git 作業場所 | 開始、状態の照合と再試行 |
| 2.1, 2.2, 2.3, 2.4 | ローカルファイル、状態遷移 | コピー対象と準備後の設定解決 |
| 3.1, 3.2, 3.3, 3.4 | GitHub PR、状態遷移、ローカルファイル、Git 作業場所 | push、PR 確認、片付け |
| 4.1, 4.2, 4.3, 4.4 | GitHub PR、状態遷移、Git 作業場所 | PR 元取得、履歴検証と再利用 |
| 5.1, 5.2, 5.3 | CLI | 引数、結果と終了状態 |

## コンポーネントとインターフェース

### CLI

実行入口は `node <toolRoot>/bin/worktree-lifecycle.mjs`。以下の各コマンドに共通の JSON 契約を適用する。カレントディレクトリは呼び出し側が指定する。

| コマンド | 引数と実行場所 |
| --- | --- |
| `start --prefix <prefix> --name <name>` | 元の作業コピー内。設定されたプレフィックスと空でない接尾辞を結合してブランチ名とする。 |
| `complete [--title <title>] [--body <body>]` | 管理対象 worktree 内。作成する PR の題名の既定値は HEAD のコミット件名、本文は空文字列。題名の空文字列は入力不備。既存 PR を再利用する場合は題名・本文を変更しない。 |
| `resume --pr <number-or-url>` | 元の作業コピー内。正の安全な整数の PR 番号または同じリポジトリの `https://github.com/OWNER/REPO/pull/NUMBER` を指定する。 |

未知、重複、欠落の引数は入力不備とする。成功時は終了コード 0、引数不備は 2、操作エラーは 1。標準出力は改行で終わる UTF-8 JSON オブジェクト一つとし、子プロセスの出力は混ぜない。

~~~typescript
type Pr = Readonly<{ number: number; url: string; head: string; base: string }>;
type Command =
  | Readonly<{ command: 'start'; prefix: string; name: string }>
  | Readonly<{ command: 'complete'; title?: string; body?: string }>
  | Readonly<{ command: 'resume'; pr: number | string }>;
type FailureStage = 'arguments' | 'repository' | 'config' | 'fetch' | 'worktree'
  | 'copy' | 'push' | 'pr' | 'cleanup';
type ErrorCode = 'INVALID_ARGUMENT' | 'DEPENDENCY_UNAVAILABLE' | 'INVALID_REPOSITORY'
  | 'UNSUPPORTED_REMOTE' | 'CONFIG_ERROR' | 'BRANCH_CONFLICT' | 'WORKTREE_CONFLICT'
  | 'OPERATION_BUSY' | 'FETCH_FAILED' | 'COPY_FAILED' | 'WORKTREE_DIRTY'
  | 'PUSH_FAILED' | 'PR_MISMATCH' | 'GITHUB_FAILED' | 'CLEANUP_FAILED'
  | 'STATE_ERROR' | 'INTERNAL_ERROR';
type Result =
  | Readonly<{ ok: true; command: 'start'; branch: string; worktreePath: string; reused: boolean }>
  | Readonly<{ ok: true; command: 'resume'; branch: string; worktreePath: string; pr: Pr; reused: boolean }>
  | Readonly<{ ok: true; command: 'complete'; branch: string; worktreePath: string; pr: Pr;
               prDisposition: 'created' | 'existing'; removed: true }>
  | Readonly<{ ok: false; command: Command['command'] | null; stage: FailureStage;
               code: ErrorCode; message: string; worktreePath: string | null; pr: Pr | null }>;
~~~

開始・再開のパスは存在する正準絶対パス。完了時のパスは除去済みの元のパス。失敗時のパスは存在と所有を再確認できた管理対象のみを返す。失敗の `pr` はその実行で確認済みの場合に返す。

### 状態遷移

| 共有する値 | 契約 |
| --- | --- |
| Git 作業場所 | `Repo` は現在のルート `worktreeRoot`、元のルート `primaryRoot`、共通領域 `commonGitDir` の正準絶対パスと、各登録の `path`、`head`、`branch`、ロック有無を持つ。`head` と `branch` は未検出または detached の場合に `null`。 |
| コピーと状態保存 | `FileRecord` はルート相対の `path`、16 進 `sha256`、アクセス `mode`。状態遷移はコピーの予定・完了・作成ディレクトリを読み取り、原子的な状態保存のコールバックを渡す。ローカルファイルは状態ファイルの場所や GitHub を参照しない。 |
| GitHub 検証結果 | `PullDetails` は `Pr` の項目に `state`、比較元・比較先の `full_name` と `headOid` を加えた内部値。`Pr` の URL は応答の `html_url` を検証し、正規の GitHub.com の対象 PR 番号と一致する値を渡す。 |

公開する内部入口は `runLifecycle(command: Command, cwd: string): Promise<Result>`。リポジトリ単位の排他ロックを取得し、解決・取得・書き込みを同時に実行する別 CLI を `OPERATION_BUSY` で止める。ロックは終了時に解除する。異常終了で残ったロックは自動で奪わず、旧プロセスが停止済みと確認した利用者がロックだけを外して再試行する。準備と完了の最中は、呼び出し側が対象パスへ書き込む別のセッションやバックグラウンド処理を止める。

- **開始**　元の作業コピーで設定を解決し、指定プレフィックスに完全一致する `workflows` 要素を選ぶ。結合したブランチ名を Git で検証し、設定された保護ブランチ、当該分岐元、PR 先との一致を拒否する。初回は `sourceBranch` のリモートから取得したコミットを起点にする。同じ開始の再試行は記録した起点と対象を使う。
- **準備**　衝突を検査して準備予定を記録し、必要ならローカル参照を作成・更新して worktree を追加する。コピー完了後に当該 worktree で設定を解決し、同じ有効なプレフィックスおよび保護対象外であることを検証する。配布設定を採用する場合は作業先の追跡版を使用する。既存の準備済み worktree を返す場合は、ブランチ、所有、作業先設定を照合してコピーを繰り返さない。
- **完了**　対象と worktree 内の設定を解決し、現在のブランチと `prTarget` を選ぶ。現在の HEAD とファイル状態を検査して push し、同じ開いた PR と push 済みコミットを確認する。直前に対象 HEAD、作業ファイルと状態記録を再検査してから Git に除去を求める。ローカル参照は保持する。途中失敗後は同じ操作で続け、push と PR の成功済み部分は Git と GitHub の現在の状態で判断する。
- **再開**　指定した PR を取得し、開いた同一リポジトリの PR と元の作業コピーにおける有効プレフィックスであることを確かめる。PR の元ブランチを取得し、取得コミットと PR の `head.sha` が一致してから準備する。準備後は作業先の `prTarget` と PR の比較先を照合する。既に同じ PR と同じ取得コミットで準備済みなら、その作業先を更新せず返す。現在の HEAD がリモートと異なる稼働中の worktree はその場で合わせず、衝突として既存作業を保持する。

リポジトリの共通 Git 管理領域の `branch-manage-workflow/lifecycle/` に、排他ロックとブランチごとのバージョン付き状態を置く。状態は操作、正準パス、完全なブランチ名、起点 OID、確認した PR 番号（再開時）、準備段階、準備時の旧ローカル OID（不在の場合は null）、コピー予定および確認済み PR と push 済み OID を含む片付け記録を持つ。予定は参照やファイルの変更前に記録し、状態を同じディレクトリの一時ファイルからの置換で更新する。記録のない対象を取得して管理下に置かず、途中の準備は、予定の古い参照・起点 OID、実パスと登録、および書き込み済みコピーを照合してから再開する。記録と Git が食い違う状態は `STATE_ERROR` または `WORKTREE_CONFLICT` として保存する。除去済みを対象パスと Git 登録の両方から確認したら状態を削除する。除去後に状態の削除が止まった場合は、確認済み PR を含む片付け段階の記録を照合して、再開時に安全に置き換えられる。

### Git 作業場所

- `inspectRepository(cwd)` は `git rev-parse` と `git worktree list --porcelain` から現在のルート、元の作業コピー、共通 Git 管理領域と worktree 登録を正準化する。Git 2.30 の line-based porcelain を使い、改行や曖昧な出力を含むルートは操作前に拒否する。リポジトリ・作業領域・index・設定のリダイレクト用 Git 環境変数を引き継がない。Git と gh は引数配列で起動し、認証プロンプトを無効にする。
- 管理対象は元の作業コピーの無視対象ディレクトリ `.worktree/` 配下の `wt-<完全なブランチ名の SHA-256 小文字16進>`。格納ディレクトリ、管理対象ルートとその親の symlink は拒否する。登録先と正準パスとブランチの一致を確認し、未登録の既存パス、移動済み・ロック済みの登録、別 worktree での使用、detached HEAD を衝突扱いにする。
- `fetchBranch(repo, branch)` は `origin` の完全な `refs/heads/<branch>` を単独取得し、`FETCH_HEAD` のコミットを使う。リモート追跡参照の既存値を起点として再利用しない。タグ・サブモジュールの再帰取得は無効とする。
- `prepareBranch(repo, branch, expectedOld, target)` は対象ブランチがどこにもチェックアウトされていないことを確認し、旧 OID を指定した `git update-ref` で作成または更新する。開始時は不在を確認する。再開時はローカル不在・同一・リモートの先祖のみ許可し、先行または分岐中のローカル参照を保持する。続いて `git worktree add <path> <branch>` で作業先を準備する。
- `inspectCleanliness(worktree)` は index と作業ファイルの差分、未追跡、無視データとサブモジュール状態を確認する。 `git status --porcelain=v2 -z --untracked-files=all --ignored=traditional --ignore-submodules=none` と追跡一覧を利用し、Git が変更を省略し得る sparse checkout、skip-worktree、assume-unchanged、実体化されたサブモジュールは片付けを拒否する。
- `pushBranch(worktree, branch, oid)` は確認した OID を `refs/heads/<branch>` に通常の push で送る。更新対象は一つとし、強制、タグ送信、サブモジュール再帰を使わない。 `removeWorktree(repo, path)` は検証済みのパスに元の作業コピーから `git worktree remove` を実行し、強制削除と prune は行わない。Git が失敗を返した場合はパスと登録を見直す。両方の除去を確認できた場合は完了とし、それ以外は残った作業先と確認済みの PR を報告する。

### ローカルファイル

- `prepareLocalFiles(source, destination, state)` は元の作業コピーの `git ls-files --others --ignored --exclude-standard -z` で候補を取得する。実ファイルと各祖先を `lstat` で確認し、ルート外、名前を安全に往復できないパス、`.git` を含むパス、ルートの `.worktree` 以下、登録済みの別 worktree、入れ子の Git 作業コピー、symlink、特殊ファイルを除外する。空ディレクトリはコピーしない。
- 作業先では追跡済みパスやその祖先・子孫とのファイル／ディレクトリ衝突を確認し、追跡対象と衝突する候補を除外する。追跡外で `git check-ignore --stdin -z` によって無視対象と確認した通常ファイルだけを、同じ相対パスに排他的に配置する。内容とモードの照合後に、同じファイルシステム上の一時ファイルを上書きを禁止できる方法で公開する。一時ファイルのパスを予定に記録し、異常終了後は当該ファイルだけを照合して回収する。既存の作業先ファイルは同一のコピー予定と内容・モードが確認できた再試行のときだけ再利用する。各祖先を検査し、シンボリックリンクをたどらない。
- コピーは独立した実ファイルを作り、読み書きおよび実行のモードを引き継ぐ。ファイルの相対パス・内容 SHA-256・アクセスモード、作成したディレクトリを Git 管理領域の状態に記録する。配置後に記録したコピーが作業先で現在も無視されることを再検査する。ソースの本文、設定値、資格情報を診断へ書き出さない。
- `LOCAL_CONFIG_FILENAME`（`.branch-manage-workflow.local.json`）は必須のコピー対象。 `REPOSITORY_DEFAULTS_FILENAME`（`.branch-manage-workflow.defaults.json`）はコピーから除き、設定解決は作業先の追跡版で行う。導入済み CLI・モジュール・フック・スキルを利用するには、各実行物を元の作業コピーに通常ファイルとして置き、両作業コピーで同じ相対パスを無視対象に設定し、実行物の依存パスをその配置または作業先のルートから解決する。元の作業コピーへ戻るシンボリックリンクや固定絶対パスでは準備できない。
- `verifyLocalFiles(worktree, state)` は Git の状態に加え、ディレクトリも含めた現物を検査する。追跡対象の正常なファイルと祖先、Git のルート管理用 `.git`、記録済みのコピーと作成ディレクトリのみを許可する。コピーの内容・モード・型の変更や削除、未登録のデータを見つけたら片付けを止める。通常の Git の除去でもコピーが消えるため、除去の直前に照合済みの実ファイルを状態領域の所有者専用の領域に退避する。除去の失敗や異常終了後は退避を保持し、同じ登録の元のパスが再確認できる場合のみ、退避したコピーを欠けたパスへ上書きせず復元できる。片付けの再試行では、異常終了前に片付け中の記録があれば、残った対象を照合して復元してから再検査する。片付け完了の確認後に退避を消す。

### GitHub PR

- `resolveOrigin(repo)` は Git による `origin` の実効 fetch／push URL を確認する。単一 URL ずつが同じ GitHub.com の `owner/repo` を指す場合に限り PR 操作を行う。HTTPS、SSH、SCP 形式を扱い、所有者とリポジトリ名は大文字小文字を同一視する。分岐元の取得も同じ `origin` を使う。
- `getPull(repo, number)` は `gh api --hostname github.com repos/{owner}/{repo}/pulls/{number}`。 `findOpenPull(repo, head, base)` は `GET repos/{owner}/{repo}/pulls` に `state=open`、`head=<owner>:<branch>`、`base=<prTarget>` を渡し `--paginate --slurp` を使う。 `createPull(repo, head, base, title, body)` は同じ一覧のエンドポイントへの POST とし、`head`、`base`、`title`、`body` の JSON 本文を標準入力で渡す。
- 返却された `head.repo.full_name`、`base.repo.full_name`、`head.ref`、`base.ref`、`state` と `head.sha` を検証する。ブランチ名は大文字小文字を区別する。フォーク、比較先違い、閉じた PR、欠落したリポジトリ情報を有効な一致としない。完全一致が複数または応答形式が不正なら失敗とする。
- 完了は push の後に照合し、再開記録のある worktree では同じ PR 番号も照合する。PR 番号を持たない作業で、比較元・比較先のリポジトリと ref が一致する開いた PR がなかった場合に限り POST を行う。合致する PR があっても push 済み OID を確認できない場合は、作成も片付けも保留する。POST の成否が確定しない場合はもう一度一覧を取得し、同じ開いた PR と push 済み OID を確認できた場合のみ片付けに進む。確認できない場合は現在の worktree を保持する。

## エラー処理

| 状況 | 結果 |
| --- | --- |
| 不正な引数・未導入・対象外リポジトリ | `INVALID_ARGUMENT`、`DEPENDENCY_UNAVAILABLE` または `INVALID_REPOSITORY`。操作を始める前に判定する。 |
| GitHub 以外・fetch と push の宛先違い | `UNSUPPORTED_REMOTE`。遠隔への書き込み前に止める。 |
| 上流の設定失敗 | `CONFIG_ERROR`。上流が示すコード、設定種別、項目を伏せ字処理したメッセージに含める。 |
| 競合、履歴分岐、管理状態が不整合 | `BRANCH_CONFLICT`、`WORKTREE_CONFLICT`、`OPERATION_BUSY` または `STATE_ERROR`。既存のファイルとローカル参照を操作対象から外す。 |
| 取得、コピー、変更残存、push、PR、片付け | 対応する段階と `FETCH_FAILED`、`COPY_FAILED`、`WORKTREE_DIRTY`、`PUSH_FAILED`、`PR_MISMATCH`、`GITHUB_FAILED` または `CLEANUP_FAILED` を返す。Git／gh の生の標準エラーは出力しない。 |

## テスト戦略

- Git とファイルの結合テストで、リモート分岐元、枝名の衝突、別 worktree、空白と非 ASCII のパス、追跡済みとの衝突、リンクや入れ子の Git の除外、設定と実行権限のコピーを確認する。元の作業コピーの実行物を移した状態で、worktree の配布物から CLI が起動できることを確認する。
- Git と制御可能な gh で、push 拒否、フォーク・別 base・閉じた PR、作成直後の通信エラー、片付け時の Git エラー、変更済み無視ファイル、追加の空ディレクトリを与え、再試行時の PR 再利用とデータ保持を確認する。
- 再開ではリモート更新、ローカル不在・同一・先祖・先行・分岐、別 worktree で使用中、稼働中 worktree の再利用、PR の比較元変更を確認する。
- CLI 直接実行で三つの正常結果と判定可能な失敗 JSON、終了コード、サブディレクトリからの動作、子プロセス出力の隔離を確認する。実 GitHub を用いる疎通は、利用を許可された検証用リポジトリで開始から PR 作成・再開まで実施する。
