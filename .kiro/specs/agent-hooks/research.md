# 調査と設計上の判断

> 旧設計の調査記録。現在の対象イベントと worktree 起動の範囲は[要件定義](requirements.md)を参照する。

## 概要

- 仕様は `agent-hooks`。両エージェントのフックと起動経路を扱うため、外部仕様の調査、上流・下流との責務の確認、起動・削除・拒否の失敗時の動作を検討した。
- Claude Code の `WorktreeCreate` と `WorktreeRemove` は一組で使う。Codex の `PreToolUse` が報告する cwd はリリースによって挙動が異なるため、実行先と照合したビルドを対象にする。
- 既存資産では `.agent-hooks/run-cc-sdd.mjs` が Node.js ESM を利用している。Claude Code と Codex の既存設定はいずれも cc-sdd の `PreToolUse` ハンドラーを持つ。基本 steering の `product.md`、`tech.md`、`structure.md` は未作成のため、ロードマップ、ローカル作業ルール、各 brief と承認済みの上流仕様を参照した。

## 調査記録

### Claude Code の作業場所と終了

- `--worktree` は `WorktreeCreate` を発火し、フックの `name` を使って作業先を用意できる。コマンドフックが標準出力に返したパスが作業場所になり、フックの失敗は作業先の準備失敗になる。ネイティブ作成を置き換えると標準の `.worktreeinclude` は適用されないため、コピーは作業 CLI に任せる。 [Claude Code の WorktreeCreate](https://code.claude.com/docs/en/hooks#worktreecreate) · [Claude Code の CLI 引数](https://code.claude.com/docs/en/cli-reference)
- 作成フックから渡した Git worktree は、削除フックが未登録だとセッション終了や `ExitWorktree` で強制削除相当の処理を受けうる。削除フックを登録し、何も変更せず終了 0 を返せば、クライアントは通常の Git 削除へ移らない。フックを別の削除ハンドラーと一緒に使うと保持を保証できない。 [Claude Code の WorktreeRemove](https://code.claude.com/docs/en/hooks#worktreeremove)
- Bash の `PreToolUse` は `tool_input.command` とイベント時の `cwd` を渡す。`CLAUDE_PROJECT_DIR` はネイティブ worktree に入っても起動元を指し続けるため、実行物の解決と対象リポジトリの設定解決は独立させる。 [Claude Code の PreToolUse](https://code.claude.com/docs/en/hooks#pretooluse) · [Claude Code のスクリプトパス](https://code.claude.com/docs/en/hooks#reference-scripts-by-path)

### Codex のシェルと実行ディレクトリ

- シェルと unified exec の matcher は `Bash` を使う。`PreToolUse` で `permissionDecision: "deny"` と理由を返せる。フックプロセスはセッション側のディレクトリで起動する。通常のフックは信頼・承認が必要で、複数の同期ハンドラーが同じイベントを処理できる。 [Codex Hooks](https://learn.chatgpt.com/docs/hooks)
- 現行の公開ソースは、ローカルの実行先 `tool_cwd` をイベント入力のトップレベル `cwd` に変換する。Codex 0.172.0 のタグにもこのエンコードと `exec_command` の cwd 解決が存在する。遠隔処理でホスト cwd に戻る経路があり、現行ソースは識別情報を渡す場合がある。0.144.1 と 0.164.0 にはセッション cwd が通知された報告がある。 [現行の PreToolUse ソース](https://github.com/openai/codex/blob/main/codex-rs/hooks/src/events/pre_tool_use.rs) · [0.172.0 の PreToolUse ソース](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/hooks/src/events/pre_tool_use.rs) · [0.172.0 の exec_command ソース](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/core/src/tools/handlers/unified_exec/exec_command.rs) · [不具合報告 #32360](https://github.com/openai/codex/issues/32360) · [不具合報告 #57184](https://github.com/openai/codex/issues/57184)
- CLI の `--cd` はエージェントの起動作業場所を指定できる。起動ラッパーは共通 CLI の作業先を子プロセスの cwd と `--cd` の両方に使う。 `SessionStart` は作業場所を切り替える手段に使わない。 [Codex CLI 引数](https://learn.chatgpt.com/docs/developer-commands?surface=cli) · [Codex SessionStart](https://learn.chatgpt.com/docs/hooks#sessionstart)
- この仕様作成時にローカルで表示したバージョンは Claude Code 2.1.329、Codex CLI 0.172.0、Node.js 22.16.0、Git 2.43.0。クライアントのイベント入出力と起動・保持を組み合わせた動作は実装時に実機で判定する。

### Git の単一コマンドと参照

- Git は複数の `-C` を順に適用する。現在のブランチは `symbolic-ref`、現在の作業コピーのルートは `rev-parse` で取得できる。`push` の refspec は送信元と宛先を持ち、短縮宛先や既定 push は Git の設定やリモートの参照に影響を受ける。 [Git のグローバル引数](https://git-scm.com/docs/git) · [git-symbolic-ref](https://git-scm.com/docs/git-symbolic-ref) · [git-rev-parse](https://git-scm.com/docs/git-rev-parse) · [git-push](https://git-scm.com/docs/git-push)

## アーキテクチャの比較

| 選択肢 | 採用判断 |
| --- | --- |
| 各クライアントに個別の Git 判定を組み込む | 同じブランチ運用の実装が二重になるため、イベントの解釈と応答だけにクライアント差分を置く。 |
| 開始を起動時のフックに集約する | Codex に作業場所を変更するイベント出力を仮定する必要があるため、通常の起動入口で共通 CLI の作業場所を確定する。 |
| 起動・イベントを共通 CLI の周りに接続する | 採用。Claude のネイティブ起動にも別途対応し、作業場所と GitHub の変更には既存の作業 CLI を使う。 |

## 設計上の判断

- **共通化**　ローカルの実行 cwd とコマンド文字列を共通の判定入力とする。Claude の開始フックと汎用起動入口では開始・再開の CLI 呼び出しと成功結果の検証を共用する。
- **再利用**　クライアントの同期実行と拒否応答、Git のローカル参照検出、上流の設定解決と状態遷移を採用する。シェルの完全な解釈やリモートの照会を依存に加えず、リテラルで表せる対象形を指定する。
- **単純化**　追加の設定・永続状態を持たせない。通常起動では両者とも共通 CLI の絶対パスから起動する。Claude のネイティブ経路は作成・保持フックが承認済みの場合に提供する。
- **境界**　アダプターの入出力と入口を公開し、配置パス・フックの登録・信頼設定をローカル導入に渡す。起動・拒否のために既存の cc-sdd ハンドラーを呼び出す必要はない。

## リスクと検証

- クライアント更新で cwd や matcher の契約が変わる可能性がある。バージョンごとに別作業場所での実行と拒否を確かめる。特に Codex はセッション cwd と実行 cwd が異なるローカル操作を、対応する各シェル経路で確認する。
- Claude の作成フックだけが有効になると、保持するはずの作業場所が削除されうる。有効化時に削除フックも確認し、実際の終了後の保持を試験する。
- 対象のコマンドは静的に判定できる形に限定する。利用可能なコマンド形と対象外の経路を導入時に示す。ローカルのフックとホスティング側のブランチ設定は独立する。
- コピー先の登録が元の作業コピーの実行ファイルを参照すると、独立した作業場所にならない。実行物をコピー先から見つけたことと、判定に使った設定のルートは別々に確認する。
