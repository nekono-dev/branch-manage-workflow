# 設定

ブランチの構成は `.branch-manage-workflow/config.json` で決めます。このファイルは `install` が標準の内容で作り、すでにあれば上書きしません。チームで同じルールを使うため、コミットしてください。

## 標準の内容

```json
{
  "default": "dev/*",
  "branches": {
    "main":  { "protected": true },
    "dev/*": { "parent": "main" }
  }
}
```

`branches` のキーは、`main` のような固定の名前か、`dev/*` のように末尾が `/*` の型です。型は、その形の名前を持つブランチすべてに当てはまります。

## ブランチごとの項目

指定できる項目は次の3つです。省略したときの値は、どのブランチでも同じです。

| 項目 | 意味 | 省略したとき |
|---|---|---|
| `parent` | どのブランチから切るか。PR の宛先にもなる | なし（大元のブランチには書かない） |
| `protected` | 直接の commit・merge・cherry-pick・push を禁止する | `false` |
| `pr` | `finish` で PR を作るか。`required`（必ず作る）、`optional`（`--pr` を付けたときだけ作る）、`none`（作らず push のみ） | `required` |

`branches` の外には、次の2つを書けます。`default` は、`start login-typo` のように短い名前を指定したときに使う型です（`parent` を持つ型を指定します）。`manualFile` は、運用マニュアル（英語版）の出力先です。省略すると `docs/branch-rule.md` になり、日本語版はファイル名に `_ja` を付けて同じ場所に作られます。

## 構成を変える例

次の例は、取りまとめ用の `develop`、急ぎの修正用の `fix/*`、版ごとの `release/*` を足したものです。

```json
{
  "default": "dev/*",
  "branches": {
    "main":      { "protected": true },
    "develop":   { "parent": "main", "protected": true },
    "dev/*":     { "parent": "develop" },
    "fix/*":     { "parent": "main" },
    "release/*": { "parent": "main", "pr": "none" }
  }
}
```

`release/*` は `main` から切り、`main` へは戻しません。作業ブランチを挟まず直接コミットします。修正版の `release/v0.1.1` を出したいときは、新しいブランチを作らず、`release/v0.1` にコミットしてタグを打ちます。

`develop` に直接コミットでき、`main` への PR は必要なときだけ作りたい場合は、`"develop": { "parent": "main", "pr": "optional" }` と書きます。

## 変更を反映する

設定を書き換えたら `install` をもう一度実行してください。運用マニュアルが新しい設定で作り直されます。

## 読み込み時にエラーになる設定

- 型に `parent` が無い。`parent` が `branches` に無い名前や型を指している。`parent` をたどると元に戻る。
- 型どうしが重なる（`a/*` と `a/b/*`）。固定の名前が型にも当てはまる（`dev/*` と `dev/x`）。
- 直接コミットするブランチ（`protected` ではなく、`pr` が `required` でないもの。例の `release/*`）を、同じく直接コミットするブランチから切る。PR を必ず作る作業ブランチは、どこからでも切れます。
- 古い形式の項目（`bases`、`defaultBase`、一番外側の `prefix`）が残っている。
