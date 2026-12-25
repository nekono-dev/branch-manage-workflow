import assert from "node:assert/strict";
import test from "node:test";
import { TEMPLATES, parseConfig } from "../src/config.mjs";
import { judge } from "../src/guard.mjs";

// main / develop は保護。dev/* は develop、fix/* と release/* は main から切る
const CFG = parseConfig({
  default: "dev/*",
  branches: {
    main: { protected: true },
    develop: { parent: "main", protected: true },
    "dev/*": { parent: "develop" },
    "fix/*": { parent: "main" },
    "release/*": { parent: "main", pr: "none" },
  },
});
const deny = [
  ["git merge dev/x", "main"],
  ["git commit -m x", "main"],
  ["git -C . commit -m x", "main"],
  ["git cherry-pick abc", "main"],
  ["git push", "main"],
  ["git push origin main", "dev/x"],
  ["git push origin HEAD:main", "dev/x"],
  ["git push origin +dev/x:refs/heads/main", "dev/x"],
  ["git push --force origin main", "dev/x"],
  ["git push origin :main", "dev/x"],
  ["gh pr merge 3 --squash", "dev/x"],
  ["echo hi && git push origin main", "dev/x"],
  ["FOO=1 git commit -m x", "main"],
  ["git commit -m x", "develop"],
  ["git push origin develop", "dev/x"],
  ["git merge dev/x", "develop"],
  // 親の接頭辞（パターン）から外れたブランチ作成
  ["git checkout -b dev/x main", "dev/y"],
  ["git checkout -b dev/x", "main"],
  ["git switch -c fix/x develop", "dev/y"],
  ["git switch -c feature/x origin/develop", "dev/y"],
  ["git branch dev/x main", "dev/y"],
  ["git branch fix/x", "develop"],
  ["git worktree add -b dev/x ../x main", "dev/y"],
  ["git worktree add -b fix/x ../x", "develop"],
  ["git checkout -b dev/x HEAD", "main"],
  // 直接コミット型（release/*）は親（main）からしか切れない
  ["git checkout -b release/v1 develop", "dev/y"],
  ["git checkout -b release/v1.1 release/v1", "release/v1"],
  ["git checkout -b release/v1.1", "release/v1"],
  ["git switch -c release/v1 dev/y", "dev/y"],
  ["git branch release/v1 HEAD", "dev/y"],
  // 直接コミット型への強制 push は拒否
  ["git push --force origin release/v1", "dev/y"],
  ["git push -f", "release/v1"],
  ["git push origin +release/v1", "dev/y"],
  ["git push --force-with-lease origin release/v1", "release/v1"],
];
const allow = [
  ["git status", "main"],
  ["git log", "main"],
  ["git fetch origin main", "main"],
  ["git commit -m x", "dev/x"],
  ["git push origin developer", "dev/x"],
  ["git merge main", "dev/x"],
  ["git push -u origin dev/x", "dev/x"],
  ["gh pr create --base main", "dev/x"],
  ["node bin/bmw.mjs start foo", "main"],
  ["echo git push origin main", "dev/x"],
  // 正しい親からのブランチ作成、親以外の（固定名でない）起点、作成でない branch 操作
  ["git checkout -b fix/x main", "dev/y"],
  ["git switch -c dev/x develop", "main"],
  ["git switch -c dev/x origin/develop", "main"],
  ["git checkout -b release/v1 main", "dev/y"],
  ["git checkout -b release/v1 origin/main", "dev/y"],
  ["git switch -c release/v2", "main"],
  ["git checkout -b feature/x dev/y", "dev/y"],
  ["git branch -d dev/x", "main"],
  ["git branch --list", "main"],
  ["git branch -m old new", "main"],
  ["git checkout dev/x", "main"],
  ["git worktree add ../x dev/x", "main"],
  ["git worktree add -b fix/x ../x main", "dev/y"],
  // 作業ブランチ同士の結合は止めない
  ["git merge fix/x", "dev/y"],
  ["git merge --no-ff fix/x", "dev/y"],
  ["git merge dev/y", "fix/x"],
  ["git cherry-pick abc123", "dev/y"],
  ["git rebase fix/x", "dev/y"],
  ["git checkout -b dev/z fix/x", "dev/y"],
  ["git switch -c dev/z fix/x", "fix/x"],
  ["git push origin dev/y", "dev/y"],
  ["git push --force-with-lease origin dev/y", "dev/y"], // 作業ブランチの force push は止めない
  // 直接コミット型（release/*）は直接 commit / merge / push できる
  ["git commit -m x", "release/v1"],
  ["git cherry-pick abc", "release/v1"],
  ["git merge fix/x", "release/v1"],
  ["git push", "release/v1"],
  ["git push origin release/v1", "dev/y"],
  ["git push -u origin release/v1", "release/v1"],
  ["git push origin HEAD:release/v1", "dev/y"],
];

for (const [c, b] of deny) test(`deny: ${c} @${b}`, () => assert.ok(judge(c, b, CFG)));
for (const [c, b] of allow) test(`allow: ${c} @${b}`, () => assert.equal(judge(c, b, CFG), null));

// 例外: 保護されたブランチが自分の親を取り込む操作（develop が main を取り込む）
test("保護ブランチは親を取り込める", () => {
  for (const c of ["git merge main", "git merge origin/main", "git merge --no-edit origin/main", "git merge -m 'x y' main", "git merge --continue", "git merge --abort"])
    assert.equal(judge(c, "develop", CFG), null, c);
  assert.equal(judge("git commit -m x", "develop", CFG, { merging: true }), null);
  assert.equal(judge("git push", "develop", CFG, { synced: true }), null);
  assert.equal(judge("git push origin develop", "develop", CFG, { synced: true }), null);
  assert.equal(judge("git push origin HEAD:develop", "develop", CFG, { synced: true }), null);
  assert.equal(judge("git push origin develop 2>&1", "develop", CFG, { synced: true }), null); // リダイレクトは引数ではない
  assert.equal(judge("git merge origin/main 2>&1", "develop", CFG), null);
});
test("保護ブランチは自身のリモートへ fast-forward で追従できる", () => {
  for (const [c, b] of [["git pull --ff-only", "develop"], ["git pull --ff-only origin develop", "develop"], ["git pull --ff-only origin", "main"], ["git merge --ff-only origin/develop", "develop"], ["git merge --ff-only refs/remotes/origin/main", "main"], ["git -C . pull --ff-only", "develop"]])
    assert.equal(judge(c, b, CFG), null, c);
});
test("追従の例外は広がらない（--ff-only 無し・他ブランチ・rebase 等は拒否）", () => {
  for (const [c, b] of [["git merge --ff-only origin/other", "develop"], ["git merge origin/develop", "develop"], ["git merge --ff-only dev/x", "develop"], ["git pull", "develop"], ["git pull origin develop", "develop"], ["git pull --rebase", "develop"], ["git pull --ff-only --rebase", "develop"], ["git pull --ff-only --no-ff", "develop"], ["git pull --ff-only --no-rebase", "develop"], ["git pull --ff-only origin other", "develop"], ["git pull --ff-only upstream develop", "develop"], ["git pull --ff-only origin develop extra", "develop"]])
    assert.ok(judge(c, b, CFG), c);
  assert.equal(judge("git pull", "dev/x", CFG), null); // 作業ブランチは対象外
});
test("取り込みの例外は他の操作に広がらない", () => {
  for (const [c, b, ctx] of [
    ["git merge dev/x", "develop", {}],
    ["git merge main dev/x", "develop", {}],
    ["git merge develop", "main", {}], // 親が子を取り込むのは対象外
    ["git commit -m x", "develop", {}],
    ["git commit -m x", "develop", { merging: false, synced: true }],
    ["git push", "develop", {}],
    ["git push --force origin develop", "develop", { synced: true }],
    ["git push origin +develop", "develop", { synced: true }],
    ["git push origin develop main", "develop", { synced: true }],
    ["git push origin HEAD:main", "develop", { synced: true }],
    ["git push", "main", { synced: true }],
    ["git cherry-pick abc", "develop", { merging: true }],
  ])
    assert.ok(judge(c, b, CFG, ctx), `${c} on ${b}`);
});

test("protected の既定は false なので、保護しない設定なら固定名にも直接コミットできる", () => {
  const cfg = parseConfig({ branches: { main: { protected: true }, develop: { parent: "main", pr: "optional" }, "dev/*": { parent: "develop" } } });
  assert.equal(judge("git commit -m x", "develop", cfg), null);
  assert.equal(judge("git push origin develop", "dev/x", cfg), null);
  assert.ok(judge("git push --force origin develop", "dev/x", cfg)); // 直接コミット型への強制 push は拒否
  assert.ok(judge("git commit -m x", "main", cfg));
});

test("cgflow: develop/<ID> への直接の commit・push は拒否し、main の取り込みは許可する", () => {
  const c = parseConfig(TEMPLATES.cgflow);
  assert.ok(judge("git commit -m x", "develop/001", c));
  assert.ok(judge("git push origin develop/001", "feature/001/a", c));
  assert.equal(judge("git commit -m x", "feature/001/a", c), null);
  assert.equal(judge("git merge origin/main", "develop/001", c), null);
});

test("親がパターンの枝は、名前に合う親か同じ ID の兄弟からしか作れない", () => {
  const c = parseConfig(TEMPLATES.cgflow);
  const ok = [
    ["git checkout -b feature/001/a", "develop/001"],
    ["git checkout -b feature/blog/admin/a", "develop/blog/admin"],
    ["git switch -c feature/fix-x/a", "hotfix/fix-x"],
    ["git branch feature/001/a origin/develop/001", "main"],
    ["git checkout -b feature/001/b", "feature/001/a"],
    ["git worktree add -b feature/001/a .worktree/x develop/001", "main"],
  ];
  for (const [cmd, on] of ok) assert.equal(judge(cmd, on, c), null, `${on}: ${cmd}`);
  const ng = [
    ["git checkout -b feature/api", "develop/001", /name it feature\/<id>\/<name>/],
    ["git checkout -b feature/002/x", "develop/001", /must be cut from develop\/002 or hotfix\/002/],
    ["git checkout -b feature/001/x", "main", /not main/],
    ["git checkout -b feature/001/x", "feature/002/a", /must be cut from/],
    ["git branch feature/001/x HEAD~1", "develop/001", /must be cut from/],
  ];
  for (const [cmd, on, why] of ng) assert.match(judge(cmd, on, c) ?? "", why, `${on}: ${cmd}`);
});

// 本リポジトリは /work/repo。/work/other は別のリポジトリ、/tmp はリポジトリの外
const DIRS = { "/": "outside", "/tmp": "outside", "/work": "outside", "/work/other": "outside", "/work/repo": "inside", "/work/repo/src": "inside", "/work/clone": "inside" };
const fakeRepo = (cwd) => ({
  cwd,
  probe: (d) => DIRS[d] ?? null,
  hasGit: (d) => ["/work/repo", "/work/other", "/work/clone"].includes(d),
  isProject: (word) => word === "git@example.com:me/repo.git" || DIRS[word] === "inside",
});
const judgeAt = (command, cwd = "/work/repo") => judge(command, "main", CFG, { repo: fakeRepo(cwd) });

test("本リポジトリの外を対象にすると確かめられる git コマンドは拒否しない", () => {
  const allowed = [
    'D=$(mktemp -d); cd "$D"\ngit init -q lib && git -C lib commit -q -m a\ngit init -q app && cd app\ngit worktree add -q -b b1 ../w\ngit -C ../w commit -m b\ngit push origin main',
    'D="$(mktemp -d)" && git -C "$D" init -q && git -C "$D" commit -m x',
    "D=$(mktemp -d /tmp/sub.XXXX); cd $D; git init -q app && cd app; git worktree add -q ../w1 -b b1",
    'S=/tmp; D="$(mktemp -d "$S/sub.XXXX")"; cd "$D" && git init -q && git commit -m x',
    "S=/work; D=$(mktemp --directory ${S}/sub.XXXX) && git -C $D commit -m x",
    "D=$(mktemp -d -p /tmp) && git -C $D commit -m x",
    "D=$(mktemp -d --tmpdir=/tmp sub.XXXX) && git -C $D commit -m x",
    "D=$(mktemp -d); E=$(mktemp -d $D/sub.XXXX) && git -C $E commit -m x",
    "cd /tmp; D=$(mktemp -d sub.XXXX) && git -C $D commit -m x",
    "cd /work/other && git worktree add -b b1 ../w",
    "git -C /work/other commit -m x",
    "git init /tmp/x && cd /tmp/x && git commit -m x",
    'D=$(mktemp -d); git init -q -b main "$D/app" && cd "$D/app" && git commit -m x',
    "mkdir /tmp/y && cd /tmp/y && git init && git commit -m x",
    "git clone https://example.com/lib.git /tmp/lib && git -C /tmp/lib commit -m x",
    "cd /work/other; git worktree add -b b1 ../w && cd ../w && git commit -m x",
  ];
  for (const c of allowed) assert.equal(judgeAt(c), null, c);
  assert.equal(judgeAt("git commit -m x", "/work/other"), null);
});

test("本リポジトリへの操作や、場所を確かめられない操作は従来どおり拒否する", () => {
  const denied = [
    "git commit -m x",
    "cd src && git commit -m x",
    "cd /work/clone && git commit -m x",
    'cd "$UNKNOWN" && git commit -m x',
    "cd /tmp/none; git commit -m x",
    "cd /work/other || git commit -m x",
    "cd /work/other | cat; git commit -m x",
    "(cd /work/other && ls); git commit -m x",
    "git -C /work/other status && git commit -m x",
    "cd /work/other && git -C /work/repo commit -m x",
    "cd /work/other && cd /work/repo && git push origin main",
    "cd /work/other && git --git-dir=/work/repo/.git commit -m x",
    "cd /work/other && GIT_DIR=/work/repo/.git git commit -m x",
    "cd /work/other && git push git@example.com:me/repo.git HEAD:main",
    "cd /work/other && git push /work/repo main",
    "git clone git@example.com:me/repo.git /tmp/c && cd /tmp/c && git push origin main",
    "D=$(mktemp -d -p .); cd $D && git commit -m x",
    "git init && git commit -m x",
    "D=$(mktemp -d sub.XXXX); cd $D && git commit -m x",
    "D=$(mktemp -d ./sub.XXXX); cd $D && git commit -m x",
    "D=$(mktemp -d /work/repo/sub.XXXX); cd $D && git commit -m x",
    "D=$(mktemp -d /work/repo/src/sub.XXXX); cd $D && git commit -m x",
    "D=$(mktemp -d /tmp/../work/repo/sub.XXXX); cd $D && git commit -m x",
    "D=$(mktemp -d -p src); cd $D && git commit -m x",
    "D=$(mktemp -d --tmpdir=/work/repo sub.XXXX); cd $D && git commit -m x",
    'D=$(mktemp -d $UNKNOWN/sub.XXXX); cd "$D" && git commit -m x',
    "D=$(mktemp -d /tmp/none/sub.XXXX); cd $D; git commit -m x",
    "D=$(mktemp -d /tmp/sub); cd $D; git commit -m x",
    "D=$(mktemp /tmp/sub.XXXX); cd $D; git commit -m x",
    "cd /work/other && gh pr merge 3",
  ];
  for (const c of denied) assert.ok(judgeAt(c), c);
});

test("ヒアドキュメントの本文はコマンドとして判定しない", () => {
  const allowed = [
    "cat > t.sh <<'EOF'\ngit push origin main\ngh pr merge 1\nEOF\necho done",
    "python3 - <<EOF\ngit commit -m x\nEOF",
    "cat <<-EOF > a\n\tgit push origin main\n\tEOF",
    "cat <<A <<B\ngit push origin main\nA\ngit push origin main\nB",
    'git commit -m "$(cat <<\'EOF\'\ngh pr merge の説明\nit\'s\nEOF\n)"',
  ];
  for (const c of allowed) assert.equal(judge(c, "dev/x", CFG), null, c);
});

test("実行される本文や、ヒアドキュメントの後ろのコマンドは判定する", () => {
  const denied = [
    "bash <<'EOF'\ngit push origin main\nEOF",
    "cat <<'EOF' | sh\ngit push origin main\nEOF",
    "ssh host <<EOF\ngit push origin main\nEOF",
    "cat <<EOF\n$(\ngit push origin main\n)\nEOF",
    "cat > a <<'EOF'\nx\nEOF\ngit push origin main",
    'echo "<<EOF"\ngit push origin main\nEOF',
    "# <<EOF\ngit push origin main\nEOF",
    "cat <<< EOF\ngit push origin main\nEOF",
    "cat <<EOF\ngit push origin main",
  ];
  for (const c of denied) assert.ok(judge(c, "dev/x", CFG), c);
});

test("本リポジトリ内では、行き先が分かればその場所のブランチで判定する", () => {
  const BRANCHES = { "/work/repo": "main", "/work/repo/.worktree/x": "dev/x" };
  const at = (command, cwd) => {
    const dirs = { "/": "outside", "/work": "outside", "/work/repo": "inside", "/work/repo/.worktree/x": "inside" };
    const repo = { cwd, probe: (d) => dirs[d] ?? null, hasGit: () => true, isProject: () => false, state: (d) => ({ branch: BRANCHES[d] }) };
    return judge(command, BRANCHES[cwd], CFG, { repo });
  };
  assert.equal(at("cd /work/repo/.worktree/x && git commit -m x", "/work/repo"), null);
  assert.equal(at("git -C .worktree/x commit -m x", "/work/repo"), null);
  assert.ok(at("cd /work/repo && git commit -m x", "/work/repo/.worktree/x"));
  assert.ok(at("git -C /work/repo merge dev/x", "/work/repo/.worktree/x"));
  assert.ok(at("cd /work/repo/.worktree/x && git push origin main", "/work/repo"));
  assert.ok(at("cd /work/repo/.worktree/none; git commit -m x", "/work/repo"));
  assert.ok(at("(cd /work/repo/.worktree/x && ls); git commit -m x", "/work/repo"));
});

test("保護ブランチへの push の拒否理由には、現在のブランチではなく宛先を出す", () => {
  assert.equal(judge("git push origin HEAD:main", "dev/x", CFG), "git push to protected branch main");
  assert.equal(judge("git push", "develop", CFG), "git push to protected branch develop");
});
