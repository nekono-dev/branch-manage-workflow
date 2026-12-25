# 設定

ブランチの構成は `.branch-manage-workflow/config.json` で定義する。このファイルは `install` が標準の内容で作成し、既に存在する場合は上書きしない。チームで同じルールを使うため、コミットする。

## 1. 雛形

`install` の `--template` で、次の雛形から選ぶ。省略した場合はパターンB（`oneflow`）を使う。雛形が使われるのは `config.json` を新しく作成するときだけである。作成後に構成を変える場合は、`config.json` を直接編集する。

```sh
npx -y github:nekono-dev/branch-manage-workflow install --template gitflow
```

| パターン | `--template` の値 | ブランチ |
|---|---|---|
| A | `gitflow` | `main`、`develop`、`feature/*`、`release/*`、`hotfix/*` |
| B（標準） | `oneflow` | `main`、`feature/*` |
| C（beta） | `cgflow` | `main`、`develop/*`、`feature/*`、`hotfix/*` |

`branches` のキーは、固定のブランチ名（`main`）か、末尾が `/*` のパターン（`feature/*`）である。パターンは、その形の名前を持つすべてのブランチに適用される。

### 1.1 パターンA: gitflow

```json
{
  "default": "feature/*",
  "branches": {
    "main":      { "protected": true },
    "develop":   { "parent": "main", "protected": true, "pr": "none" },
    "feature/*": { "parent": "develop" },
    "release/*": { "parent": "develop", "target": ["main", "develop"] },
    "hotfix/*":  { "parent": "main", "target": ["main", "develop"] }
  }
}
```

- `feature/*`: `develop` から切り、PR で `develop` に取り込む。
- `release/*`: `develop` から切り、`main` と `develop` のそれぞれに PR を作成する。
- `hotfix/*`: `main` から切り、`main` と `develop` のそれぞれに PR を作成する。

`develop` は自動では作成されない。導入後に `main` から作成して push する。

### 1.2 パターンB: oneflow

```json
{
  "default": "feature/*",
  "branches": {
    "main":      { "protected": true },
    "feature/*": { "parent": "main" }
  }
}
```

`feature/*` を `main` から切り、PR で `main` に取り込む。長期間維持するブランチは `main` のみである。

### 1.3 パターンC: cgflow（Clean-history Gitflow、beta）

> **beta**: この雛形は試験的な提供である。実際のエージェントでの動作は未検証で、設定の書き方や動作は今後変更する可能性がある。

```json
{
  "branches": {
    "main":       { "protected": true },
    "develop/*":  { "parent": "main", "protected": true },
    "hotfix/*":   { "parent": "main", "protected": true },
    "feature/*":  { "parent": ["develop/*", "hotfix/*"] }
  }
}
```

`develop/*` は長寿ブランチではなく、親タスクごとに作り、複数の `feature/*` をまとめて `main` に取り込んだら捨てるブランチである。緊急の修正では、`develop/*` の代わりに `hotfix/*` を使う。

`feature/*` の名前は `feature/<ID>/<名前>` とする。`<ID>` は親の `develop/*`、`hotfix/*` の `*` に当たる部分で、数字に限らず任意の文字列を使える（`/` も含められる）。たとえば `feature/blog/api` の親は、`develop/blog` または `hotfix/blog` である。親の候補が複数存在する場合はエラーになる。

エージェントが `git` で直接ブランチを作る場合も、名前が規則に合わないとき、または親以外から切ろうとしたときは、フックが拒否する。同じ `<ID>` の `feature/*` から切ることはできる。

作業は次の順で進める。

1. `start develop/001` で親を作成する（同時に push される）。
2. `start feature/001/api` で作業し、`finish` で `develop/001` への PR を作成する。
3. PR をスカッシュマージする。
4. すべての `feature/*` を取り込んだら、`finish develop/001` で `main` への PR を作成し、通常のマージで取り込む。

マージ方法は本ツールの管理外であり、GitHub でマージする人が選ぶ。

各雛形から生成される運用マニュアルの例は、次のとおりである。

- [gitflow](example/gitflow_ja.md)
- [oneflow](example/oneflow_ja.md)
- [cgflow（beta）](example/cgflow_ja.md)

## 2. ブランチごとの項目

指定できる項目は次の4つである。省略時の値は、どのブランチでも同じである。

| 項目 | 意味 | 省略時の値 |
|---|---|---|
| `parent` | 切り出し元のブランチ。固定名のほか、パターンまたはパターンのリストも指定できる（パターンC） | なし（根のブランチには指定しない） |
| `target` | `finish` で作成する PR の宛先のリスト（`["main", "develop"]`） | `parent` のみ |
| `protected` | 直接の commit・merge・cherry-pick・push を禁止する。固定名のブランチは `finish` もできない。パターンは `finish` で PR を作成できる | `false` |
| `pr` | `finish` で PR を作成するか。`required`（必ず作成）、`optional`（`--pr` を指定した場合のみ作成）、`none`（作成せず push のみ） | `required` |

### 2.1 複数の宛先

`finish` は、`target` の宛先ごとに PR を1つ作成する。次の規則に従う。

- 同じ宛先の PR が既にある場合は作り直さない。push したコミットは、その PR に反映される。
- 宛先にないコミットが1つもない場合は、その宛先の PR を作成しない。
- 途中で失敗した場合は、`finish` を再実行すると残りの PR を作成する。

すべての PR を確認してマージする。GitHub の「Automatically delete head branches」を有効にしている場合に、片方をマージした時点でブランチが削除され、残りの PR に影響しないかは未確認である。

## 3. 全体の項目

`branches` の外には、次の3つを指定できる。

| 項目 | 意味 |
|---|---|
| `default` | `start login-typo` のように短い名前を指定した場合に使うパターン。`parent` を持つパターンを指定する |
| `manualFile` | 運用マニュアル（英語版）の出力先。省略時は `docs/branch-rule.md`。日本語版は同じ場所に、ファイル名へ `_ja` を付けて作成する |
| `setup` | 作業フォルダの作成後に実行するコマンドのリスト。省略時は何も実行しない |

### 3.1 依存の導入（setup）

作業フォルダには `node_modules` などがコピーされない。`setup` にコマンドを書くと、`start` が作業フォルダを新しく作るたびに、その場所で順に実行する。`finish` で削除した作業フォルダを作り直した場合も実行する。開いたままの作業フォルダを `start` した場合は実行しない。

```json
"setup": ["npm ci", "cd api && npm ci"]
```

`install` の `--setup` で、次のプリセットを書き込める。指定しない場合、`setup` は書き込まない。

| `--setup` の値 | 書き込まれる `setup` |
|---|---|
| `npm` | `["node -e \"require('fs').accessSync('package.json')\" && npm ci"]` |
| `pnpm`（beta） | `["pnpm --dir . install --frozen-lockfile"]` |

> **beta**: `pnpm` のプリセットは試験的な提供である。

npm と pnpm は、実行した場所に `package.json` がないと親フォルダへさかのぼり、元の作業コピーの `node_modules` を書き換える。プリセットはこれを防ぐ指定（npm は `package.json` の存在確認、pnpm は `--dir .`）を含む。手で書く場合、`package.json` がないブランチがありえるなら同様に指定する。

各コマンドは作業フォルダを起点に、それぞれ別のシェルで実行する。出力は失敗した場合だけ末尾を表示する。失敗すると残りのコマンドは実行せず、作業フォルダは残して、実行し直すコマンドを表示する。

`setup` は元の作業コピーの `config.json` を読む。コマンドは利用者の権限で実行され、パッケージの導入時スクリプトも動くため、内容を確認してから使う。

## 4. 構成の変更例

`develop` への直接コミットを許可し、`main` への PR を必要な場合のみ作成するには、`"develop": { "parent": "main", "pr": "optional" }` と指定する（`protected` は指定しない）。

## 5. 変更の反映

設定を変更した後は、`install` を再実行する。運用マニュアルが新しい設定で再生成される。

## 6. エラーになる設定

次の設定は、読み込み時にエラーになる。

- パターンに `parent` がない。`parent` が `branches` にない名前を指している。`parent` が循環している。
- 固定名のブランチがパターンを `parent` にしている。`parent` のリストに固定名が含まれる。パターンを `parent` にしたブランチに `target` を指定している。
- パターンどうしが重なる（`a/*` と `a/b/*`）。固定の名前がパターンに該当する（`feature/*` と `feature/x`）。
- `target` がリストでない、空である、重複がある。`branches` にない名前やパターン、自分自身を含む。`pr: none` のブランチに指定している。
- 直接コミット型のブランチ（`protected` でなく、`pr` が `required` でないもの。`pr: none` の `release/*`）を、別の直接コミット型から切る。PR を必須とする作業ブランチは、どのブランチからでも切れる。
- `setup` がコマンドのリストでない。
- 旧形式の項目（`bases`、`defaultBase`、最上位の `prefix`）が残っている。
