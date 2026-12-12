# 設定

ブランチの構成は `.branch-manage-workflow/config.json` で定義する。このファイルは `install` が標準の内容で作成し、既に存在する場合は上書きしない。チームで同じルールを使うため、コミットする。

## 1. 標準の内容

```json
{
  "default": "dev/*",
  "branches": {
    "main":  { "protected": true },
    "dev/*": { "parent": "main" }
  }
}
```

`branches` のキーは、固定のブランチ名（`main`）か、末尾が `/*` のパターン（`dev/*`）である。パターンは、その形の名前を持つすべてのブランチに適用される。

## 2. ブランチごとの項目

指定できる項目は次の3つである。省略時の値は、どのブランチでも同じである。

| 項目 | 意味 | 省略時の値 |
|---|---|---|
| `parent` | 切り出し元のブランチ。PR の宛先を兼ねる | なし（根のブランチには指定しない） |
| `protected` | 直接の commit・merge・cherry-pick・push を禁止する | `false` |
| `pr` | `finish` で PR を作成するか。`required`（必ず作成）、`optional`（`--pr` を指定した場合のみ作成）、`none`（作成せず push のみ） | `required` |

## 3. 全体の項目

`branches` の外には、次の2つを指定できる。

| 項目 | 意味 |
|---|---|
| `default` | `start login-typo` のように短い名前を指定した場合に使うパターン。`parent` を持つパターンを指定する |
| `manualFile` | 運用マニュアル（英語版）の出力先。省略時は `docs/branch-rule.md`。日本語版は同じ場所に、ファイル名へ `_ja` を付けて作成する |

## 4. 構成の変更例

次の例は、統合用の `develop`、緊急修正用の `fix/*`、版ごとの `release/*` を追加した構成である。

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

`release/*` は `main` から切り、`main` には戻さない。作業ブランチを経由せず、直接コミットする。修正版の `release/v0.1.1` を出す場合は、新しいブランチを作らず、`release/v0.1` にコミットしてタグを打つ。

`develop` への直接コミットを許可し、`main` への PR を必要な場合のみ作成するには、`"develop": { "parent": "main", "pr": "optional" }` と指定する。

## 5. 変更の反映

設定を変更した後は、`install` を再実行する。運用マニュアルが新しい設定で再生成される。

## 6. エラーになる設定

次の設定は、読み込み時にエラーになる。

- パターンに `parent` がない。`parent` が `branches` にない名前やパターンを指している。`parent` が循環している。
- パターンどうしが重なる（`a/*` と `a/b/*`）。固定の名前がパターンに該当する（`dev/*` と `dev/x`）。
- 直接コミット型のブランチ（`protected` でなく、`pr` が `required` でないもの。上の例の `release/*`）を、別の直接コミット型から切る。PR を必須とする作業ブランチは、どのブランチからでも切れる。
- 旧形式の項目（`bases`、`defaultBase`、最上位の `prefix`）が残っている。
