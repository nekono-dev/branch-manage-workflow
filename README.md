# branch-manage-workflow

コーディングエージェント（Claude Code や Codex）に作業を任せていると、`main` に直接コミットされたり、手元の作業中のファイルを書き換えられたり、終わったはずの作業が push されないまま残ったりします。指示書に「ブランチを切ってから作業して」と書いても、毎回守られるとは限りません。

branch-manage-workflow は、この決まりごとを仕組みにするツールです。導入すると、エージェントは作業のたびに専用のブランチと作業フォルダを用意し、終わったら push して PR（変更の取り込み依頼）を作ります。`main` を直接変えようとするコマンドは、実行前に止められます。あなたがすることは、ふだんどおり作業を依頼し、出来上がった PR を確認してマージするだけです。

## 仕組み

標準の設定では、使うブランチは2種類です。`main` は完成したものを置く場所で、直接は変更しません。作業は `main` から切った `dev/〜` というブランチで行い、PR で `main` に戻します。

作業フォルダは、リポジトリ内の `.worktree/` に別に作られます（git の worktree という機能です）。手元のファイルには触れないので、あなたが編集している最中でも、エージェントは隣で別の作業を進められます。

エージェントがブランチの操作に使うコマンドは2つです。`start` が作業フォルダを用意し、`finish` が push、PR の作成、フォルダの片付けを行います。

## 始め方

Node.js 18 以上、git、GitHub CLI（`gh`。ログインしておきます）と、GitHub に push できるリポジトリが必要です。このツールを clone する必要はありません。使いたいリポジトリで、次を実行します。

```sh
npx -y github:nekono-dev/branch-manage-workflow install
```

追加されたファイルは、コミットして `main` に入れてください。作業フォルダは `main` の内容から作られるので、ここを飛ばすと作業フォルダにツールが入りません。

```sh
git add .branch-manage-workflow .claude/settings.json .claude/skills/bmw-workflow .codex/hooks.json .agents/skills/bmw-workflow .gitignore docs/branch-rule.md docs/branch-rule_ja.md
git commit -m "branch-manage-workflow を導入"
git push
```

これで準備は終わりです。Codex を使う場合だけ、追加されたフック（コマンドの実行前に割り込む仕掛け）を Codex の画面で信頼してください。

## ふだんの使い方

エージェントに「ログイン画面の誤字を直して」のように依頼します。ブランチの話をする必要はありません。作業が終わると PR の URL が返ってくるので、GitHub で内容を確認してマージします。マージはツールもエージェントも行いません。

直してほしい点があれば、続けて依頼してください。同じブランチで作業が再開し、PR が更新されます（マージ済みの場合は新しいブランチになります）。GitHub の設定で「Automatically delete head branches」を有効にしておくと、マージ済みのブランチが残らず、古い作業を誤って再開することがなくなります。

人が自分で作業するときも、同じコマンドを使えます。

```sh
node .branch-manage-workflow/bmw.mjs start login-typo    # 作業フォルダのパスが表示される
# そのフォルダに移動して、編集とコミット
node .branch-manage-workflow/bmw.mjs finish login-typo   # 元のフォルダに戻ってから実行
```

## 知っておくこと

止められるのは、エージェントが実行するコマンドだけです。人がターミナルで行う操作は制限しません。また、コマンドの文字列を見て判定する簡単な仕組みなので、あらゆる書き方を防げるわけではありません。確実に守りたい場合は、GitHub のブランチ保護を併用してください。

## もっと詳しく

ブランチを足す、PR を省くといった変更は、`.branch-manage-workflow/config.json` で行います。書き方は[設定](docs/config.md)を参照してください。`start` と `finish` の細かな動き、拒否されるコマンド、困ったときの対処は[仕様](docs/reference.md)にまとめています。このリポジトリの現在の運用ルールは[ブランチ運用マニュアル](docs/branch-rule_ja.md)、このツール自体のテストは[開発](docs/development.md)にあります。
