# リポジトリ内での作業

作業ファイル、委譲用の指示、一時データは、このリポジトリの配下に置く。cc-sdd が生成する共通ルールの委譲用パスについては、以下のリポジトリ固有の指定を優先する。

- 委譲用の指示ファイルは、Git が無視する `.cache/cc-sdd-bootstrap-scratch/` に置く。ディレクトリがなければ所有者のみアクセス可能な権限で作成し、ファイルは `mktemp` で作る。委譲が終わったら、作成したファイルを削除する。
- リポジトリのルートで `node .agent-hooks/run-cc-sdd.mjs delegate --from <codex|claude> --role <investigate|review|debug> --instructions <ファイル>` を実行する。手動で導入スクリプトを呼ぶ場合も `node .agent-hooks/run-cc-sdd.mjs install-cc-sdd` を入口に使う。
- cc-sdd フックの一時ファイルは `.cache/tmp/`、npm キャッシュは `.cache/npm/` を使う。フックの承認は利用中のクライアントで行う。
- GitHub 上で設計をレビューできるよう、仕様書を更新した作業ごとに対象の差分をコミットし、`origin/develop` に push する。
