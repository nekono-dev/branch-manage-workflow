# 設定

ブランチの構成は `.branch-manage-workflow/config.json` で定義する。このファイルは `install` が標準の内容で作成し、既に存在する場合は上書きしない。チームで同じルールを使うため、コミットする。

## 1. 雛形

`install` の `--template` で、次の雛形から選ぶ。省略した場合はパターンAを使う。雛形が使われるのは `config.json` を新しく作成するときだけである。作成後に構成を変える場合は、`config.json` を直接編集する。

```sh
npx -y github:nekono-dev/branch-manage-workflow install --template oneflow
```

| パターン | `--template` の値 | ブランチ |
|---|---|---|
| A（標準） | `gitflow` | `main`、`develop`、`feature/*`、`release/*`、`hotfix/*` |
| B | `oneflow` | `main`、`feature/*` |
| C | `releaseflow` | `main`、`feature/*`、`release/*` |

`branches` のキーは、固定のブランチ名（`main`）か、末尾が `/*` のパターン（`feature/*`）である。パターンは、その形の名前を持つすべてのブランチに適用される。

### 1.1 パターンA: gitflow

```json
{
  "default": "feature/*",
  "branches": {
    "main":      { "protected": true },
    "develop":   { "parent": "main", "protected": true },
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

### 1.3 パターンC: releaseflow

```json
{
  "default": "feature/*",
  "branches": {
    "main":      { "protected": true },
    "feature/*": { "parent": "main" },
    "release/*": { "parent": "main", "pr": "none" }
  }
}
```

`feature/*` は oneflow と同じである。`release/*` は版ごとに `main` から切り、直接コミットして、`main` には戻さない。修正版の `release/v0.1.1` を出す場合は、新しいブランチを作らず、`release/v0.1` にコミットしてタグを打つ。

## 2. ブランチごとの項目

指定できる項目は次の4つである。省略時の値は、どのブランチでも同じである。

| 項目 | 意味 | 省略時の値 |
|---|---|---|
| `parent` | 切り出し元のブランチ | なし（根のブランチには指定しない） |
| `target` | `finish` で作成する PR の宛先のリスト（`["main", "develop"]`） | `parent` のみ |
| `protected` | 直接の commit・merge・cherry-pick・push を禁止する | `false` |
| `pr` | `finish` で PR を作成するか。`required`（必ず作成）、`optional`（`--pr` を指定した場合のみ作成）、`none`（作成せず push のみ） | `required` |

### 2.1 複数の宛先

`finish` は、`target` の宛先ごとに PR を1つ作成する。次の規則に従う。

- 同じ宛先の PR が既にある場合は作り直さない。push したコミットは、その PR に反映される。
- 宛先にないコミットが1つもない場合は、その宛先の PR を作成しない。
- 途中で失敗した場合は、`finish` を再実行すると残りの PR を作成する。

すべての PR を確認してマージする。GitHub の「Automatically delete head branches」を有効にしている場合に、片方をマージした時点でブランチが削除され、残りの PR に影響しないかは未確認である。

## 3. 全体の項目

`branches` の外には、次の2つを指定できる。

| 項目 | 意味 |
|---|---|
| `default` | `start login-typo` のように短い名前を指定した場合に使うパターン。`parent` を持つパターンを指定する |
| `manualFile` | 運用マニュアル（英語版）の出力先。省略時は `docs/branch-rule.md`。日本語版は同じ場所に、ファイル名へ `_ja` を付けて作成する |

## 4. 構成の変更例

`develop` への直接コミットを許可し、`main` への PR を必要な場合のみ作成するには、`"develop": { "parent": "main", "pr": "optional" }` と指定する（`protected` は指定しない）。

## 5. 変更の反映

設定を変更した後は、`install` を再実行する。運用マニュアルが新しい設定で再生成される。

## 6. エラーになる設定

次の設定は、読み込み時にエラーになる。

- パターンに `parent` がない。`parent` が `branches` にない名前やパターンを指している。`parent` が循環している。
- パターンどうしが重なる（`a/*` と `a/b/*`）。固定の名前がパターンに該当する（`feature/*` と `feature/x`）。
- `target` がリストでない、空である、重複がある。`branches` にない名前やパターン、自分自身を含む。`pr: none` のブランチに指定している。
- 直接コミット型のブランチ（`protected` でなく、`pr` が `required` でないもの。パターンC の `release/*`）を、別の直接コミット型から切る。PR を必須とする作業ブランチは、どのブランチからでも切れる。
- 旧形式の項目（`bases`、`defaultBase`、最上位の `prefix`）が残っている。
