# 仕様

コマンドは `node .branch-manage-workflow/bmw.mjs <コマンド>` の形式で実行する。必要なものは、Node.js 18 以上、git、GitHub CLI（`gh`。PR の作成に使う）である。

## 1. install（導入と更新）

```sh
npx -y github:nekono-dev/branch-manage-workflow install [導入先リポジトリ] [--template <雛形>] [--setup <プリセット>] [--no-allow-finish]
```

導入先を省略した場合は、現在のリポジトリに導入する。`--template` は、`config.json` を新しく作成するときの雛形を指定する（[設定](config.md)。省略時は `gitflow`）。既に `config.json` がある場合は無視する。`--setup` は、依存の導入コマンドのプリセット（`npm`、`pnpm`（beta））を `config.json` の `setup` に書き込む。既に `config.json` がある場合も、`setup` がなければ追記し、あれば変更しない（[設定](config.md)の 3.1 節）。`--no-allow-finish` を指定すると、下表の許可ルールを追加しない（追加済みのルールは削除しない）。配置するものは次のとおりである。

| 配置先 | 内容 |
|---|---|
| `.branch-manage-workflow/` | ツール本体と `config.json`（`config.json` は上書きしない（`--setup` による追記を除く）） |
| `.claude/settings.json`、`.codex/hooks.json` | コマンドの実行前に割り込むフック。既存の設定は保持して追加する |
| `.codex/hooks.json` の `SessionStart` | 起動時に、変更の前に手順書を読むよう案内するフック。Codex はモデルによって手順書を読まずに編集を始めるため、Codex にのみ追加する |
| `.claude/settings.json` の `permissions.allow` | `finish` を確認なしで実行する許可ルール。既存のルールは保持して追加する |
| `.claude/skills/bmw-workflow/`、`.agents/skills/bmw-workflow/` | エージェント向けの手順書 |
| `docs/branch-rule.md`、`docs/branch-rule_ja.md` | 設定から生成する運用マニュアル（設定が不正な場合は生成しない） |
| `.gitignore` | 作業フォルダ `.worktree/` を追記する |

更新も同じコマンドで行う。ツール本体と手順書は最新の内容で上書きされるため、手順書への手作業の変更は残らない。配置済みの `bmw.mjs` から `install` を実行してもツール本体は更新されないため、`npx` を使う。版を固定する場合は、`github:nekono-dev/branch-manage-workflow#<タグまたはコミット>` を指定する。

配置されたファイルは、作業ブランチの切り出し元（`main` など）にコミットする。

## 2. start（作業の開始）

```sh
node .branch-manage-workflow/bmw.mjs start <名前またはブランチ名> [--on <土台のブランチ>]
```

設定に該当する名前（`feature/foo`、`release/v0.2`）はそのまま使う。該当しない短い名前（`foo`）には、`default` のパターンの接頭辞を付けて `feature/foo` とする。直接変更を禁止した固定名のブランチは、GitHub 側にある間は指定できない。直接変更を禁止したパターン（cgflow の `develop/*`）は指定でき、新規作成した場合はすぐに push する。パターンを `parent` にしたブランチは、名前の ID から親を決める（[設定](config.md)の 1.3 節）。

GitHub 側に同名のブランチがある場合は取得して再開し、ない場合は切り出し元の最新から作成する。結果は `created`（新規）または `resumed`（再開）と表示し、最終行に作業フォルダのパスを出力する。フォルダ名は、ブランチ名の `/` を `-` に置き換えたものである（`feature/foo` は `.worktree/feature-foo`）。`.env` などの git の管理対象外のファイルは、作業フォルダへコピーする（`node_modules`、`.worktree`、Python の仮想環境を除く。仮想環境は `pyvenv.cfg` の有無で判定する）。コピーしたフォルダ内のシンボリックリンクは、書かれている指し先のまま作成する。

作業フォルダを新しく作った場合は、コピーの後に `config.json` の `setup` を順に実行する（[設定](config.md)の 3.1 節）。

固定名のブランチ（`develop` など）も、`parent` があれば、GitHub 側にない場合に切り出し元の最新から作成し、すぐに push する。直接変更を禁止した固定名（gitflow の `develop`）は push だけを行い、作業フォルダは作らず、パスも出力しない。どちらの場合も、切り出し元を GitHub から取得できなければ作成しない。

指定したブランチを既に開いている場合は、新しいフォルダを作らず、そのパスを出力する。GitHub 側が先行していれば、手元を追従させる。手元と GitHub 側の履歴が分岐している場合や、未コミットの変更と衝突する場合は、何も変更せずに終了する。

### 2.1 未マージの作業ブランチに重ねる（--on）

レビュー待ちの `feature/A` の変更を前提に `feature/B` を進める場合は、`start feature/B --on feature/A` とする。`feature/A` の GitHub 側の最新から切り、以降の `finish` は `feature/A` を宛先にした PR を作成する。

- 指定できるのは、同じ設定（`feature/*` など）に該当する、PR が必須で宛先が1つの作業ブランチである。cgflow では親の ID も同じものに限る。
- `feature/A` が GitHub 側にない場合や、手元に未 push のコミットがある場合は、作成せずに終了する。既にある `feature/B` を後から重ねることはできない。
- 土台は git の設定（`bmw-stack.<ブランチ>`）に記録する。記録のない別の端末では、GitHub 側の PR の宛先から復元する。

`feature/A` の PR がマージされた後に `feature/B` を `finish` すると、PR の宛先をマージ先（`main` など）に変更する。スカッシュマージなどで `feature/A` のコミットが `feature/B` に残っている場合は、何も push せずに終了し、`git rebase --onto` のコマンドを表示する。作業フォルダで実行して動作を確認し、`finish` を再実行する。載せ直したブランチの push は、以前に手元にあった内容を置き換える場合に限り、上書き（`--force-with-lease`）で行う。

別の端末で、`finish` の前に GitHub が PR の宛先を `main` に変更した場合（マージ時に `feature/A` を削除した場合など）は、土台を復元できない。`git rebase --onto origin/main <feature/A の先端>` で載せ直し、`git push --force-with-lease` を実行する。

## 3. finish（作業の完了）

```sh
node .branch-manage-workflow/bmw.mjs finish [名前] [--pr|--no-pr]
```

未コミットの変更がないことを確認して push し、設定に応じて、PR の宛先（`target`。省略時は切り出し元）ごとに PR を作成する（既にある場合は、その PR を出力する。詳細は[設定](config.md)の 2.1 節）。名前を省略した場合は、現在のフォルダのブランチを対象とする。`pr: required` のブランチに `--no-pr` を、`pr: none` のブランチに `--pr` を指定するとエラーになる。

作業フォルダが `.worktree/` 配下にある場合は、フォルダを削除する。push 済みであれば、手元のブランチも削除する。GitHub 側には残るため、同じ名前で `start` すれば再開できる。

サブモジュール（別のリポジトリを埋め込んだフォルダ）を初期化した作業フォルダは、git が通常の削除を拒否する。この場合は、失われるものがないことを確認してから、`--force` を付けて削除する。次のいずれかがあるときは削除せず、理由と作業フォルダの場所を表示して、終了コード 1 で終了する（push と PR の作成は完了している）。保存または破棄してから、`finish` を再実行する。

- 未コミットの変更、または管理対象にしていないファイル
- サブモジュール内の、GitHub 側にないコミット、または stash（退避した変更）

作業の途中で別の端末へ移る場合は、`finish` を使わず、作業フォルダで `git push -u origin <ブランチ>` を実行する。

再開は、常に GitHub 側のブランチを基準とする。手元にのみブランチが残り、切り出し元にないコミットがある場合は、未 push の作業とみなして終了する（push するか、`git branch -D` で削除する）。GitHub に接続できない場合も、作り直さずに終了する。

## 4. エージェント向けの手順書

フックで拒否するだけでは、エージェントは使えないコマンドを試行して失敗し、トークン（利用量）を余分に消費する。手順書（SKILL）は、「直して」「追加して」などの依頼を、`start`、作業とコミット、`finish` の流れに対応付ける。作業の完了後は、指示を待たずに `finish` まで実行させる。調査や質問のみの依頼では使用しない。

作業フォルダの扱いがエージェントごとに異なるため、手順書は2種類ある。Claude Code では `cd` で一度移動し、コミットと `finish` はサブエージェントではなく本体が行う。Codex ではコマンドのたびに作業フォルダを指定し、`start`、コミット、`finish` で権限の引き上げを要求する。

## 5. 拒否される操作

フックは次の操作を拒否し、`start` と `finish` を案内する（`blocked:` と表示される）。

- 直接変更を禁止したブランチへの merge、commit、cherry-pick、push、pull。および `gh pr merge`。
- 直接コミット型のブランチ（`pr: none` の `release/*` など）への強制 push。作業ブランチの強制 push は拒否しない。
- 親をパターンにしたブランチ（cgflow の `feature/*`）で、名前が `<接頭辞><ID>/<名前>` でないもの、または親か同じ `<ID>` のブランチ以外から切るもの。
- 設定に反するブランチの作成。たとえば `main` から切るブランチには `feature/*` などの対応する名前が必要で、直接コミット型のブランチは切り出し元からのみ作成できる。

作業ブランチどうしのマージと、作業ブランチからの分岐は拒否しない。

判定の対象は、本リポジトリ（作業フォルダと、同じ origin を持つ別の複製を含む）への操作である。本リポジトリの外を対象にすると確かめられた git コマンドは拒否しない。確かめられるのは、実在する別のリポジトリと、同じコマンド内で `mktemp -d`、`git init`、`git clone` により作る場所への `cd` と `git -C` である。`mktemp -d` に作成先（`-p` を含む）を指定した場合は、親フォルダが実在して本リポジトリの外にあり、テンプレートに `XXX` が含まれるときに限る。場所を確かめられない場合は、本リポジトリへの操作とみなして判定する。`gh pr merge` は、場所にかかわらず拒否する。

本リポジトリ内では、`cd` と `git -C` の行き先が分かる場合、行き先のブランチで判定する。`main` を開いている場所からでも、作業フォルダへの `cd` に続くコミットは拒否しない。逆に、作業フォルダから `main` を開いている場所へのコミットは拒否する。行き先が分からない場合は、今いる場所のブランチで判定する。

ヒアドキュメント（`<<EOF`）の本文は、ファイルの内容などのデータとみなして判定しない。ただし、本文をシェル（`bash`、`sh`、`ssh` など）へ渡す場合と、区切り語を引用符で囲まずに本文で `$( )` を使う場合は判定する。

直接変更を禁止したブランチでも、次の2つの操作は許可する。

1. 切り出し元の取り込み（gitflow の `develop` が `main` を取り込む場合）。`git merge main`、競合があれば解消して `git commit`、`git push` の順に行う。他の変更が混在する場合と、強制 push は拒否する。
2. GitHub 側の同名ブランチへの追従。`git pull --ff-only` と `git merge --ff-only origin/<ブランチ>` が該当する。

## 6. トラブルシューティング

| 症状 | 対処 |
|---|---|
| `node not found: bmw hook disabled` と表示される | エージェントの実行環境に Node.js を導入する。フックが暗黙に無効化されないよう、Node.js がない場合はコマンドの実行を停止する |
| `start` が失敗する | GitHub に接続できるか、切り出し元のブランチが push されているかを確認する |
| Codex でフックが動作しない | フックを信頼する操作が完了しているかを確認する |

## 7. manual（運用マニュアルの出力）

```sh
node .branch-manage-workflow/bmw.mjs manual                          # 標準出力へ（--lang ja か --lang en で片方のみ）
node .branch-manage-workflow/bmw.mjs manual --out docs/branches.md    # ファイルへ保存（日本語版は docs/branches_ja.md）
```

設定をもとに、ブランチの一覧、ブランチの関係図、`start` と `finish` の手順を出力する。エージェントを使わないメンバーへの配布に利用できる。
