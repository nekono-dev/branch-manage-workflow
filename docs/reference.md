# 仕様

コマンドは `node .branch-manage-workflow/bmw.mjs <コマンド>` の形で実行します。必要なものは、Node.js 18 以上、git、GitHub CLI（`gh`。PR の作成に使います）です。

## install（導入と更新）

```sh
npx -y github:nekono-dev/branch-manage-workflow install [導入先リポジトリ]
```

導入先を省略すると、現在のリポジトリに入れます。次のものを配置します。

| 配置先 | 内容 |
|---|---|
| `.branch-manage-workflow/` | ツール本体と `config.json`（`config.json` は上書きしない） |
| `.claude/settings.json`、`.codex/hooks.json` | コマンドの実行前に割り込むフック。既存の設定は残して追加する |
| `.claude/skills/bmw-workflow/`、`.agents/skills/bmw-workflow/` | エージェント向けの手順書（下記） |
| `docs/branch-rule.md`、`docs/branch-rule_ja.md` | 設定から作る運用マニュアル（設定が不正なときは作らない） |
| `.gitignore` | 作業フォルダ `.worktree/` を追記する |

更新も同じコマンドです。ツール本体と手順書は最新の内容で上書きされるので、手順書を手で書き換えても残りません。配置済みの `bmw.mjs` から `install` を実行してもツール本体は更新されないため、`npx` を使ってください。版を固定したい場合は、`github:nekono-dev/branch-manage-workflow#<タグまたはコミット>` と指定します。

配置したファイルは、作業ブランチの切り出し元（`main` など）にコミットしてください。

## start（作業を始める）

```sh
node .branch-manage-workflow/bmw.mjs start <名前またはブランチ名>
```

設定に当てはまる名前（`dev/foo` や `release/v0.2`）はそのまま使います。当てはまらない短い名前（`foo`）には、`default` の型の先頭部分を付けて `dev/foo` にします。直接変更を禁止したブランチは指定できません。

GitHub 側に同じ名前のブランチがあればそれを取得して再開し、なければ切り出し元の最新から新しく作ります。結果は `created`（新規）か `resumed`（再開）として表示され、最後の行に作業フォルダのパスが出ます。フォルダ名はブランチ名の `/` を `-` にしたものです（`dev/foo` は `.worktree/dev-foo`）。`.env` のような git の管理対象外のファイルは、作業フォルダへコピーされます（`node_modules` と `.worktree` は除きます）。

そのブランチをすでにどこかで開いている場合は、新しいフォルダを作らず、そのパスを表示します。GitHub 側が先に進んでいれば追いつかせます。手元と GitHub 側の履歴が分かれている場合や、未コミットの変更と衝突する場合は、何も変えずに止まります。

## finish（作業を終える）

```sh
node .branch-manage-workflow/bmw.mjs finish [名前] [--pr|--no-pr]
```

未コミットの変更がないことを確かめて push し、設定に応じて切り出し元への PR を作ります（すでにあれば、その PR を表示します）。名前を省略すると、現在いるフォルダのブランチが対象です。`pr: required` のブランチに `--no-pr` を、`pr: none` のブランチに `--pr` を付けるとエラーになります。

作業フォルダが `.worktree/` の下にあれば、フォルダを削除します。push 済みなら、手元のブランチも削除します。GitHub 側には残るので、同じ名前で `start` すれば再開できます。途中で別の端末へ移りたいときは、`finish` を使わず、作業フォルダで `git push -u origin <ブランチ>` を実行してください。

再開は、常に GitHub 側のブランチが基準です。手元にだけブランチが残っていて、切り出し元に無いコミットがある場合は、push していない作業とみなして止まります（push するか、`git branch -D` で削除します）。GitHub に接続できないときも、作り直さずに止まります。

## エージェント向けの手順書

フックで拒否するだけだと、エージェントは使えないコマンドを試しては失敗し、トークン（利用量）を余分に使います。手順書（SKILL）は、「直して」「追加して」といった依頼を、`start`、作業とコミット、`finish` の流れに結び付けます。作業が終われば、指示を待たずに `finish` まで実行させます。調査や質問だけの依頼では使いません。

作業フォルダの扱いがエージェントごとに違うため、文面は2種類あります。Claude Code では `cd` で一度移動し、コミットと `finish` はサブエージェントではなく本体が行います。Codex ではコマンドのたびに作業フォルダを指定し、`start`、コミット、`finish` では権限の引き上げを求めます。

## 拒否されるコマンド

フックは次の操作を拒否し、`start` と `finish` を案内します（`blocked:` と表示されます）。

- 直接変更を禁止したブランチへの merge、commit、cherry-pick、push、pull。`gh pr merge`。
- 直接コミットするブランチ（`release/*` など）への強制 push。作業ブランチの強制 push は止めません。
- 設定に合わないブランチの作成。たとえば `main` から切るブランチは `dev/*` のような対応する名前が必要で、`release/*` は切り出し元からしか作れません。

作業ブランチどうしのマージや、作業ブランチからの枝分かれは止めません。

禁止したブランチでも、次の2つは許可します。1つは、自分の切り出し元を取り込む操作です（例の `develop` が `main` を取り込む）。`git merge main`、競合があれば解消して `git commit`、`git push` の順で行います。ほかの変更が混じる場合や、強制 push は拒否します。もう1つは、GitHub 側の自分自身に追いつくだけの `git pull --ff-only` と `git merge --ff-only origin/<ブランチ>` です。

## 困ったとき

`node not found: bmw hook disabled` と表示された場合は、エージェントが動く環境に Node.js を入れてください。フックが黙って無効にならないよう、Node.js が無いとコマンドの実行そのものを止めます。

`start` が失敗する場合は、GitHub に接続できるか、切り出し元のブランチが push されているかを確認してください。

Codex でフックが働かない場合は、フックを信頼する操作が済んでいるかを確認してください。

## manual（運用マニュアルの出力）

```sh
node .branch-manage-workflow/bmw.mjs manual                          # 画面に出力（--lang ja か --lang en で片方だけ）
node .branch-manage-workflow/bmw.mjs manual --out docs/branches.md    # 保存（日本語版は docs/branches_ja.md）
```

設定をもとに、ブランチの一覧、ブランチの関係図、`start` と `finish` の手順を出力します。エージェントを使わないメンバーへの配布に使えます。
