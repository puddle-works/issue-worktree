/**
 * Tests of the parts that read nothing: names, addresses, lists and text.
 *
 * @module
 */
import { assert, assertEquals } from "jsr:@std/assert@1.0.19";
import { parseOrigin, parseWorktrees, repoOf } from "./git.ts";
import { branchFor, isForIssue, pathFor, slug } from "./names.ts";
import { clean, shellWord } from "./text.ts";

Deno.test("names: a title becomes a short piece of a branch name", () => {
  const cases: Array<[string, string]> = [
    ["Short title", "short-title"],
    ["fix: Don't lose the user's work!", "fix-dont-lose-the-users-work"],
    ["Café — déjà vu", "cafe-deja-vu"],
    ["../../etc/passwd", "etc-passwd"],
    ["--force", "force"],
    ["a..b.lock @{x} ~^:?*[\\", "a-b-lock-x"],
    ["🎉🎉", ""],
    ["日本語", ""],
    ["", ""],
    [
      "This title is a good deal longer than any branch name should be",
      "this-title-is-a-good-deal-longer-than",
    ],
    ["x".repeat(60), "x".repeat(40)],
    [`${"y".repeat(40)} z`, "y".repeat(40)],
  ];
  for (const [title, want] of cases) assertEquals(slug(title), want, title);
});

Deno.test("names: the branch and the path beside the main checkout", () => {
  assertEquals(branchFor(198, "Short title"), "feature/198-short-title");
  assertEquals(branchFor(198, "🎉"), "feature/198");
  assertEquals(
    pathFor("/home/me/dev/my-repo", false, 198, "Short title"),
    "/home/me/dev/my-repo-198-short-title",
  );
  assertEquals(pathFor("/home/me/my-repo", false, 7, ""), "/home/me/my-repo-7");
  assertEquals(pathFor("/srv/my-repo.git", true, 7, "A"), "/srv/my-repo-7-a");
  assertEquals(pathFor("/app", false, 7, "A"), "/app-7-a");
});

Deno.test("names: branches that are issue 198's", () => {
  for (
    const name of [
      "198",
      "198-old-title",
      "feature/198-x",
      "issue-198",
      "issue-198-x",
      "fix/issue-198",
      "fix/issue-198-x",
      "Fix/198-X",
      "ISSUE-198",
      "a/b/198-c",
    ]
  ) assert(isForIssue(name, 198), name);
});

Deno.test("names: branches that are not issue 198's", () => {
  for (
    const name of [
      "1980-x",
      "feature/1198-x",
      "capture-198",
      "198x",
      "198_x",
      "release-2026.198",
      "feature/198/x",
      "issue-1980",
      "issue198",
      "main",
      "",
    ]
  ) assert(!isForIssue(name, 198), name);
});

Deno.test("origin: only an address on github.com gives a repository", () => {
  for (
    const address of [
      "https://github.com/example-owner/my.repo",
      "https://github.com/example-owner/my.repo.git",
      "https://github.com/example-owner/my.repo/",
      "https://someone:secret@github.com/example-owner/my.repo.git",
      "git@github.com:example-owner/my.repo.git",
      "ssh://git@github.com/example-owner/my.repo.git",
      "ssh://git@ssh.github.com:443/example-owner/my.repo.git",
    ]
  ) assertEquals(repoOf(address), "example-owner/my.repo", address);
  for (
    const address of [
      "",
      "/srv/git/my-repo.git",
      "https://gitlab.com/example-owner/my-repo",
      "https://github.com.example.com/example-owner/my-repo",
      "https://example.com/github.com/example-owner/my-repo",
      "https://github.com@example.com/example-owner/my-repo",
      "https://github.com/example-owner",
      "https://github.com/../..",
      "git@github.com:example-owner/..",
      "https://github.com/a/b/c",
    ]
  ) assertEquals(repoOf(address), null, address);
});

Deno.test("git: the worktree list is read whole", () => {
  const listed = [
    "worktree /x/my repo",
    "HEAD aaa",
    "branch refs/heads/main",
    "",
    "worktree /x/two\nlines",
    "HEAD bbb",
    "detached",
    "locked",
    "",
    "worktree /x/three",
    "HEAD ccc",
    "branch refs/heads/fix/198-x",
    "locked initializing",
    "prunable gone",
    "",
    "",
  ].join("\0");
  assertEquals(parseWorktrees(listed), [
    {
      path: "/x/my repo",
      head: "aaa",
      branch: "main",
      bare: false,
      locked: false,
    },
    {
      path: "/x/two\nlines",
      head: "bbb",
      branch: "",
      bare: false,
      locked: true,
    },
    {
      path: "/x/three",
      head: "ccc",
      branch: "fix/198-x",
      bare: false,
      locked: true,
    },
  ]);
  assertEquals(parseWorktrees("worktree /x/r.git\0bare\0\0"), [
    { path: "/x/r.git", head: "", branch: "", bare: true, locked: false },
  ]);
});

Deno.test("git: origin's answer gives its default branch and its branches", () => {
  assertEquals(
    parseOrigin(
      "ref: refs/heads/trunk/a\tHEAD\nabc\tHEAD\nabc\trefs/heads/trunk/a\ndef\trefs/heads/x/HEAD\n",
    ),
    { trunk: "trunk/a", branches: ["trunk/a", "x/HEAD"] },
  );
  assertEquals(parseOrigin(""), { trunk: null, branches: [] });
  assertEquals(parseOrigin("abc\tHEAD\nabc\trefs/heads/main\n").trunk, null);
});

Deno.test("text: nothing from elsewhere can do anything where it is shown", () => {
  assertEquals(
    clean("a\u001b[31mb\r\nc\u202Ed\u200Be ${{ vault }}", 200),
    "a[31mb cde $ {{ vault }}",
  );
  assertEquals(clean("🎉🎉🎉", 2), "🎉🎉…");
});

Deno.test("text: a path is one word of a command", () => {
  assertEquals(shellWord("/home/me/my-repo_1.2"), "/home/me/my-repo_1.2");
  assertEquals(shellWord("/home/me/my repo"), "'/home/me/my repo'");
  assertEquals(shellWord("/a/it's $(x)"), `'/a/it'\\''s $(x)'`);
  assertEquals(shellWord("~x"), "'~x'");
});
