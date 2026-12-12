# branch-manage-workflow

ブランチの種類（`dev/*`・`fix/*`・`release/*` など）ごとに、切り出し元・直接変更の可否・PR の要否を設定で決め、作業ブランチを `.worktree/` 配下で運用する小さなツール。作業場所の用意から PR 作成・片付けまでを `start` / `finish` の2コマンドで行う。

## 導入

**前提**: Node.js 18 以上、git、GitHub CLI（`gh`。`finish` の PR 作成に必要）。

クローンは不要。導入先のリポジトリで次を実行する。

```sh
cd <導入先リポジトリ>
npx -y github:nekono-dev/branch-manage-workflow install
```

- 導入先を別の場所にする場合は末尾にパスを付ける（`... install <導入先リポジトリ>`）。
- 導入のたびに `.gitignore` へ作業場所 `.worktree/` を追記する（既に書いてあれば何もしない）。
- 更新も同じコマンド。スクリプト・フック・SKILL を最新にし、`config.json` は上書きしない。
- エージェント向けの SKILL（作業手順書。下記）も配備する。配備した SKILL を手で書き換えても、更新で上書きされる。
- 導入・更新のたびに、配備先の `config.json` から運用マニュアルを英語版 `docs/branch-rule.md` と日本語版 `docs/branch-rule_ja.md` に生成する。冒頭に互いへの切り替えリンクが付く（設定が不正な場合はマニュアルの生成だけ skipped になる）。設定を変えたら `install` を再実行すると更新される。出力先は `config.json` の `manualFile`（リポジトリ内の相対パス）で変えられる。単発で出すときは `manual --out <ファイル>` を使う。
- 版を固定したい場合は `github:nekono-dev/branch-manage-workflow#<タグまたはコミット>` とする。
- 導入と更新は `npx` で行う。配備先の `.branch-manage-workflow/bmw.mjs` から `install` を実行しても、スクリプトは更新されない。

- `.branch-manage-workflow/` に `bmw.mjs` などを配備し、`.claude/settings.json` と `.codex/hooks.json` に PreToolUse フックを**追加**する（既存設定は保持、再実行しても重複しない。パス変更時のみ更新）。
- フックは `node "$(git rev-parse --show-toplevel)/.branch-manage-workflow/bmw.mjs" hook` を呼ぶ（リポジトリ相対。worktree でも同じ形で解決される）。
- **配備物・フック設定・SKILL はコミットして、新しい作業ブランチの親になるブランチ（`main` など）に入れる**。`start` は親の最新から worktree を作るため、親に無いと worktree にスクリプトが存在しない。
- Node.js が見つからない環境では、フックは終了コード 2 で Bash 実行を止め、`node not found: bmw hook disabled` と表示する（フックが静かに無効化されるのを避けるため）。Node.js を入れれば解消する。
- Codex はフックの信頼承認を手動で行う。

## エージェント向け SKILL

フックだけだと、エージェントは使えないコマンドを試しては拒否され、トークンを余計に使う。SKILL は「直して」「追加して」といった依頼を `start` → 作業・コミット → `finish` の手順に結び付ける。作業が終わったら、利用者の指示を待たずに `finish`（push と、設定に応じた PR 作成）まで実行させる。調査や質問だけの依頼では使わせない。

クライアントごとにシェルの作業フォルダの扱いが違うため、文面は2本に分かれる。

| 配備先 | 元ファイル | 作業フォルダの扱い |
|---|---|---|
| `.claude/skills/bmw-workflow/SKILL.md`（Claude Code） | `src/skills/claude/SKILL.md` | `cd <パス>` を単独で一度実行する。サブエージェントには `cd` が引き継がれないので、コミットと `finish` は本体が行う |
| `.agents/skills/bmw-workflow/SKILL.md`（Codex） | `src/skills/codex/SKILL.md` | 呼び出しのたびに作業フォルダを指定する（`cd` は引き継がれない）。`start`・コミット・`finish` は権限の引き上げを要求する |

## 設定（`.branch-manage-workflow/config.json`）

`install` が既定値で作成する（既存の設定は上書きしない）。**チームで共有するためコミットする。**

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

`branches` のキーは固定名（`main`）か、末尾が `/*` のパターン（`dev/*`）。各ブランチの設定は次の3つだけで、**既定値はどのブランチでも同じ**。

| キー | 意味 | 既定値 |
|---|---|---|
| `parent` | 切り出し元。`finish` の PR の宛先も兼ねる | なし（根のブランチは書かない） |
| `protected` | 直接の commit・merge・cherry-pick・push を禁止する | `false` |
| `pr` | `finish` で PR を作るか。`required`（必ず）/ `optional`（`--pr` を付けたときだけ）/ `none`（作らず push のみ） | `required` |

ルートの他のキー: `default`（短縮名で `start` したときに使うパターン。`parent` を持つパターンであること）、`manualFile`（英語版マニュアルの出力先。省略すると `docs/branch-rule.md`。日本語版は拡張子の前に `_ja` を付けた同じ場所）。

次の設定は読み込み時にエラーになる。

- パターンに `parent` が無い、`parent` が `branches` に無い／パターンを指す、`parent` が循環している。
- パターン同士が重なる（`a/*` と `a/b/*`）、固定名がパターンに該当する（`dev/*` と `dev/x`）。
- **直接コミット型**（`protected` でなく `pr` が `required` でない。例: 上の `release/*`）を、別の直接コミット型から切る。作業ブランチ（`pr: required`）はどの枝からでも切れる。
- 旧形式のキー（`bases`・`defaultBase`・トップレベルの `prefix`）が残っている。

運用の例:

- `develop` を直接コミット可にして `main` への PR を任意にする: `"develop": { "parent": "main", "pr": "optional" }`（`protected` は書かない）。`finish --pr` のときだけ `main` への PR を作る。
- 版ごとの `release/*` は `main` から切り、`main` へは戻さない: `"release/*": { "parent": "main", "pr": "none" }`。`release/v0.1.1` のような修正版は新しい枝にせず、`release/v0.1` に直接コミットしてタグを打つ。

## 使い方（最小の核）

以下は導入先リポジトリでの使い方。コマンドは `start` と `finish` の2つだけ。

```sh
node .branch-manage-workflow/bmw.mjs start <名前|ブランチ名>   # 作業場所を用意する（下記）
node .branch-manage-workflow/bmw.mjs finish [名前] [--pr|--no-pr]   # push → 設定に応じて親への PR を作る → worktree を片付ける
node --test test/*.test.mjs      # テスト（ツール本体のリポジトリで実行。エージェントは起動しない）
```

| 段階 | 作業ブランチ（`pr: required`） | 直接コミット型（`release/*` など） |
|---|---|---|
| `start` | 親から新しい枝を切り `.worktree/` に worktree を作る。リモートに枝があれば取得して再開し、なければ親の最新から切る | 同じ | |
| 作業 | worktree で commit | worktree で commit（子ブランチは不要） |
| `finish` | push して親への PR を作る（既存 PR は再利用） | push のみ（`pr: optional` なら `--pr` で PR を作る） |
| 片付け | `.worktree/` 配下の worktree と、push 済みのローカルブランチを削除（リモートに残る） | 同じ |

- `start <名前>`: 設定に該当する名前（`dev/foo`・`release/v0.2` など。保護されたブランチはエラー）はそのまま使う。該当しない短縮名（`foo`）は `default` のパターンの接頭辞を付ける（`dev/foo`）。出力の `created` / `resumed` で、新規か再開かが分かる。ブランチが既にメインの作業コピーなどで開かれている場合は、新しい worktree を作らずそのパスを返す（リモートが先行していれば、その位置まで早送りする。ローカルとも分岐している場合や、未コミットの変更が衝突する場合は変更せずエラー）。途中で別の環境に移るときは、`finish` ではなく作業場所の中で `git push -u origin <ブランチ>` を使う。
- `finish`: `pr: required` のブランチで `--no-pr`、`pr: none` のブランチで `--pr` を付けるとエラー。保護されたブランチではエラー。worktree を片付けるのは `.worktree/` 配下のときだけ。
- **正本はリモート**: `finish` はローカルブランチを消すので、再開は常に `origin` のブランチから行う。リモートに無ければ親の最新から作り直す。ローカルだけに残った枝は、親に無い独自コミットがあれば未 push の作業としてエラーで止まる（push するか `git branch -D` で消す）。`origin` に繋がらないときも、親から作り直さずエラーで止まる。`finish` するまでの間はローカルだけで完結し、リモートへは問い合わせない。
- PR のマージ後にリモートのブランチが残ると、同名の `start` で古い枝を再開してしまう。GitHub の「Automatically delete head branches」を有効にすることを推奨する。
- worktree のディレクトリ名はブランチ名の `/` を `-` にしたもの（`dev/foo` → `.worktree/dev-foo`）。
- 元の作業コピーの Git 無視ファイル（`.env` 等）は worktree にコピーされる（`node_modules`・`.worktree` は除外）。
- **破壊的変更**: `resume` と `--base` は廃止した。`start` が再開も兼ね、種類はブランチ名（`start fix/foo`）で指定する。

## エージェントを使う検証（明示したときだけ実行）

SKILL とフックが実際のエージェントで想定どおり働くかは、ツール本体のリポジトリで次を実行して確かめる。**実行するたびに Claude Code / Codex を起動してトークンを消費する**ため、`npm test` には含めず、対象を指定しないと何も起動しない。

```sh
npm run test:e2e -- claude          # Claude Code で確認
npm run test:e2e -- codex           # Codex で確認
npm run test:e2e -- all             # 両方
npm run test:e2e -- codex hook      # フックの確認だけ（flow を指定すると SKILL の流れだけ）
npm run test:e2e -- claude --keep   # 成功しても検証用フォルダを残す
```

- 一時フォルダに使い捨てのリポジトリと仮のリモートを作り、実行した作業コピー（worktree でもよい）の `src/` を導入して使う。GitHub には接続せず、`gh` は代役に差し替える。
- `flow`: bmw に触れない日本語の依頼を「変更」「続きの修正」「質問だけ」の順に出し、SKILL の読み込み、`start` / `finish` の実行、push・PR 作成の回数、`main` と元の作業コピーが変わらないことを確かめる。
- `hook`: SKILL の文面が前提にしている、フックから見た作業フォルダの扱い（`cd` が引き継がれるか、どの書き方が拒否されるか）を確かめる。失敗したら SKILL の見直しが必要。
- 失敗した場合は検証用フォルダを残し、場所を表示する（フックの記録と各エージェントの出力が入る）。
- 前提: `claude` / `codex` がログイン済みであること。利用者全体の指示（`~/.claude/CLAUDE.md` など）も読まれる。
- 権限: Claude Code はシェル・編集を確認なしで許可して起動する。Codex は権限の引き上げを自動審査にし、フックの信頼確認を省いて起動する。Codex の利用者設定は書き換えない。
- エージェントの応答は毎回同じではないので、失敗したら記録を見て、仕組みの不具合か一度きりの揺れかを切り分ける。

## マニュアル生成

```sh
node .branch-manage-workflow/bmw.mjs manual                    # 標準出力へ（日本語・英語の両方。`--lang ja` / `--lang en` で片方だけ）
node .branch-manage-workflow/bmw.mjs manual --out docs/branches.md   # ファイルへ保存（英語版が指定のファイル、日本語版が docs/branches_ja.md）（エージェントを使わないメンバーへ配布）
```

設定から、ブランチの一覧（役割・保護・親・PR の要否）、ブランチ関係図（Mermaid の gitGraph。色を使わない黒の細線で、線がブランチ、丸がコミット、合流が PR によるマージ）、start/finish の手順を日本語で出力する。GitHub 上でそのまま図として描画される。

PreToolUse フックは次を拒否して `start` / `finish` を案内する。

- 保護されたブランチ（`protected: true`）への直接の merge / commit / cherry-pick / push、および `gh pr merge`
- 直接コミット型のブランチ（`release/*` など）への強制 push。作業ブランチの強制 push は止めない。
- 設定に反するブランチ作成（`git checkout -b` / `git switch -c` / `git branch` / `git worktree add -b`）。固定名のブランチから切る名前は、その親を持つ設定（`dev/*` など）に一致しなければならない。直接コミット型のパターンは親からしか切れない（例: `develop` から `release/x`、`release/v1` から `release/v1.1` は拒否）。親以外の（固定名でない）起点から切る作業ブランチは対象外。

例外として、保護されたブランチが自分の親を取り込む操作（例: `develop` が `main` を取り込む）は止めない。そのブランチ上で `git merge main`（`origin/main` 可）→ 競合があればエージェントが手作業で解消 → `git commit` → `git push` と進める。許可するのは、親のマージ（`--continue` / `--abort` 含む）、マージ中のコミット、親の取り込みだけを含む状態での、そのブランチ自身への強制でない push のみ。ほかの変更を混ぜたコミットがある状態や `--force` は拒否される。

もう一つの例外として、保護されたブランチが自身のリモートへ追従するだけの操作（`git pull --ff-only [origin <ブランチ>]`、`git merge --ff-only origin/<ブランチ>`）は止めない。`--ff-only` の無い `git pull`、`--rebase`、`--no-ff`、自分以外のブランチの取り込みは拒否される。

作業ブランチ同士の結合は止めない。`fix/` のブランチを `dev/` のブランチへマージする、`dev/` のブランチから `fix/` のブランチを切る、といった操作は許可される。Codex ではフックの信頼承認が別途必要。

必要なもの: Node.js、git、GitHub CLI(`gh`)。
