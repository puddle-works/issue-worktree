/**
 * Tests of what a check and a run do, on real git repos in a temporary
 * folder, one or more per acceptance criterion.
 *
 * @module
 */
import {
  assert,
  assertEquals,
  assertRejects,
  assertStringIncludes,
} from "jsr:@std/assert@1.0.19";
import { ADDRESS, gh, git, issue, repos } from "./_lib/fixture_test.ts";
import type { Repos, Said } from "./_lib/fixture_test.ts";
import type { Runner, Tools } from "./_lib/run.ts";
import { answer } from "./_lib/answer.ts";
import { check, model, run } from "./issue_worktree.ts";

const OPEN = {
  "repos/example-owner/my-repo/issues/198": issue(198, "Short title"),
  "repos/example-owner/my-repo/issues/42": issue(42, "Don't lose my work"),
};
const DESK = "/work/desk";

/** Checks an issue; gives the answer's text, or null for no items. */
async function checked(
  tools: Tools,
  number = 198,
): Promise<string | null> {
  const items = await check({ issue: number }, {}, tools);
  assert(items.length <= 1);
  return items.length ? answer(items[0], DESK) : null;
}

/** Runs with apply=true; gives the answer's text, or null for no items. */
async function applied(tools: Tools, number = 198): Promise<string | null> {
  const items = await run({ issue: number, apply: true }, {}, tools);
  assert(items.length <= 1);
  return items.length ? answer(items[0], DESK) : null;
}

/** `tools` with git doing something else for the commands `when` picks. */
function instead(
  tools: Tools,
  when: (line: string) => boolean,
  then: Runner,
): Tools {
  return {
    ...tools,
    git: (args, limits) =>
      when(args.join(" ")) ? then(args, limits) : tools.git(args, limits),
  };
}

const silent: Runner = () =>
  Promise.resolve({ code: 143, stdout: "", stderr: "", timedOut: true });
const refused: Runner = () =>
  Promise.resolve({
    code: 128,
    stdout: "",
    stderr: `fatal: unable to access '${ADDRESS}'`,
    timedOut: false,
  });

function fresh(r: Repos, number: number, name: string): string {
  return `Branch: feature/${number}-${name}, from origin's main
Worktree: ${r.main}-${number}-${name}
No branch, worktree or folder for it exists yet.
Nothing was created. To create both, run this in the same folder:
swamp workflow run @puddleworks/issue-worktree --repo-dir ${DESK} --input issue=${number} --input apply=true`;
}

Deno.test("AC1: a check of 198 answers the issue, the names and that nothing exists, and creates nothing", async () => {
  await using r = await repos();
  const before = await r.state();
  assertEquals(
    await checked(r.tools(gh(OPEN))),
    `#198 Short title (open)\n${fresh(r, 198, "short-title")}`,
  );
  assertEquals(await r.state(), before);
});

Deno.test("AC2: a check of 42 does the same for issue 42", async () => {
  await using r = await repos();
  const before = await r.state();
  assertEquals(
    await checked(r.tools(gh(OPEN)), 42),
    `#42 Don't lose my work (open)\n${fresh(r, 42, "dont-lose-my-work")}`,
  );
  assertEquals(await r.state(), before);
});

Deno.test("AC1: a run without apply gives the same answer and creates nothing", async () => {
  await using r = await repos();
  const before = await r.state();
  const items = await run({ issue: 198, apply: false }, {}, r.tools(gh(OPEN)));
  assertEquals(
    answer(items[0], DESK),
    `#198 Short title (open)\n${fresh(r, 198, "short-title")}`,
  );
  assertEquals(await r.state(), before);
});

Deno.test("AC1: a check only ever runs commands that read", async () => {
  await using r = await repos();
  await r.git("branch", "fix/198-x");
  await checked(r.tools(gh(OPEN)));
  await checked(r.tools(gh({})));
  assert(r.ran.length > 0);
  for (const line of r.ran) {
    assert(
      [
        /^git remote get-url origin$/,
        /^git worktree list --porcelain -z$/,
        /^git for-each-ref --format=%\(refname\) refs\/heads$/,
        /^git (-c core\.sshCommand=ssh -o BatchMode=yes -o ConnectTimeout=5 )?ls-remote --symref origin HEAD refs\/heads\/\*$/,
        /^gh api --hostname github\.com --method GET repos\/example-owner\/my-repo(\/issues\/\d+)?$/,
      ].some((read) => read.test(line)),
      line,
    );
  }
});

for (const trunk of ["main", "master"]) {
  Deno.test(`AC3: apply creates the branch from origin's ${trunk} and the worktree`, async () => {
    await using r = await repos(trunk);
    const status = await r.git("status", "--porcelain");
    const was = await r.git("rev-parse", "HEAD");
    const text = await applied(r.tools(gh(OPEN)));
    const path = `${r.main}-198-short-title`;
    const newest = await git(`${r.root}/origin.git`, "rev-parse", trunk);
    assert(newest !== was);
    assertEquals(
      text,
      `#198 Short title (open)
Branch: feature/198-short-title, from origin's ${trunk}
Worktree: ${path}
Created from origin's ${trunk} at ${newest.slice(0, 7)}. Next: cd ${path}`,
    );
    assertStringIncludes(
      await r.git("worktree", "list", "--porcelain"),
      `worktree ${path}\nHEAD ${newest}\nbranch refs/heads/feature/198-short-title`,
    );
    assertEquals(await Deno.readTextFile(`${path}/file.txt`), "two\n");
    // It tracks nothing, so a plain git push has nowhere to go.
    assertEquals(
      await r.git(
        "for-each-ref",
        "--format=%(upstream)",
        "refs/heads/feature/198-short-title",
      ),
      "",
    );
    // The main checkout is as it was.
    assertEquals(await r.git("rev-parse", "HEAD"), was);
    assertEquals(await r.git("symbolic-ref", "HEAD"), `refs/heads/${trunk}`);
    assertEquals(await r.git("status", "--porcelain"), status);
    assertEquals(
      await Deno.readTextFile(`${r.main}/file.txt`),
      "my own change\n",
    );
    // Nothing was pushed.
    assertEquals(
      await git(
        `${r.root}/origin.git`,
        "for-each-ref",
        "--format=%(refname)",
      ),
      `refs/heads/${trunk}`,
    );
  });
}

Deno.test("AC3: from a linked worktree it is still beside the main checkout", async () => {
  await using r = await repos();
  const linked = `${r.root}/elsewhere/deep`;
  await r.git("worktree", "add", "-q", "-b", "other", linked);
  await Deno.mkdir(`${linked}/sub`);
  await applied(r.tools(gh(OPEN), `${linked}/sub`));
  assert((await Deno.stat(`${r.main}-198-short-title/file.txt`)).isFile);
});

Deno.test("AC3: a folder with an accent as macOS writes it", async () => {
  // git gives the new worktree's path with the accent written another way.
  await using r = await repos("main", "issue-worktree-Cafe\u0301-");
  const same = (text: string) => text.normalize("NFC");
  const path = `${r.main}-198-short-title`;
  assertStringIncludes(
    same((await applied(r.tools(gh(OPEN))))!),
    same(`Next: cd '${path}'`),
  );
  assertStringIncludes(
    same((await checked(r.tools(gh(OPEN))))!),
    same(
      `Already there:\n- worktree ${path} on feature/198-short-title\nNothing was created.`,
    ),
  );
});

Deno.test("AC3: a hook that leaves something running doesn't hold the answer up", async () => {
  await using r = await repos();
  const hook = `${r.main}/.git/hooks/post-checkout`;
  await Deno.mkdir(`${r.main}/.git/hooks`, { recursive: true });
  await Deno.writeTextFile(hook, "#!/bin/sh\nsleep 8 &\n");
  await Deno.chmod(hook, 0o755);
  const from = Date.now();
  const text = await applied(r.tools(gh(OPEN)));
  assert(Date.now() - from < 6_000);
  assertStringIncludes(text!, "Created from");
  assert(!text!.includes("problem"));
});

Deno.test("AC3: a cd command that would not work is left out", async () => {
  await using r = await repos("main", "issue-worktree-two  spaces-");
  const text = await applied(r.tools(gh(OPEN)));
  assertStringIncludes(text!, "Created from origin's main at ");
  assert(!text!.includes("cd "));
});

Deno.test("AC3: a failing hook of the repo's own doesn't hide a created worktree", async () => {
  await using r = await repos();
  const hook = `${r.main}/.git/hooks/post-checkout`;
  await Deno.mkdir(`${r.main}/.git/hooks`, { recursive: true });
  await Deno.writeTextFile(hook, "#!/bin/sh\nexit 3\n");
  await Deno.chmod(hook, 0o755);
  const text = await applied(r.tools(gh(OPEN)));
  assertStringIncludes(text!, "Created from origin's main at ");
  assertStringIncludes(text!, "git reported a problem");
});

Deno.test("AC4: an existing worktree for the issue is named with its path, and nothing is created", async () => {
  await using r = await repos();
  const path = `${r.root}/older place`;
  await r.git("worktree", "add", "-q", "-b", "fix/issue-198-old", path);
  const before = await r.state();
  const want = `#198 Short title (open)
Branch: feature/198-short-title, from origin's main
Worktree: ${r.main}-198-short-title
Already there:
- worktree ${path} on fix/issue-198-old
Nothing was created.`;
  assertEquals(await checked(r.tools(gh(OPEN))), want);
  assertEquals(await applied(r.tools(gh(OPEN))), want);
  assertEquals(await r.state(), before);
});

Deno.test("AC4: a worktree whose folder is gone still counts, and is said to be gone", async () => {
  await using r = await repos();
  const path = `${r.root}/older`;
  await r.git("worktree", "add", "-q", "-b", "198-old", path);
  await Deno.remove(path, { recursive: true });
  const before = await r.state();
  assertStringIncludes(
    (await applied(r.tools(gh(OPEN))))!,
    `- worktree ${path} on 198-old (its folder is gone)\nNothing was created.`,
  );
  assertEquals(await r.state(), before);
});

Deno.test("AC4: existing branches are named, here and on origin, and nothing is created", async () => {
  await using r = await repos();
  const origin = `${r.root}/origin.git`;
  await r.git("branch", "issue-198");
  await r.git("branch", "Fix/198-both");
  await git(origin, "branch", "Fix/198-both", "main");
  await git(origin, "branch", "feature/198-theirs", "main");
  await git(origin, "branch", "feature/1980-other", "main");
  const before = await r.state();
  const text = await applied(r.tools(gh(OPEN)));
  assertStringIncludes(
    text!,
    `Already there:
- branch Fix/198-both, here and on origin
- branch feature/198-theirs, on origin
- branch issue-198, here
Nothing was created.`,
  );
  assertEquals(text, await checked(r.tools(gh(OPEN))));
  assertEquals(await r.state(), before);
});

Deno.test("AC4: anything at the path is named, and nothing is created", async () => {
  const cases: Array<
    [string, (r: Repos, path: string) => Promise<unknown>, string]
  > = [
    ["a folder", (_, p) => Deno.mkdir(p), "folder PATH"],
    ["a file", (_, p) => Deno.writeTextFile(p, "mine"), "file PATH"],
    [
      "a link to nothing",
      (_, p) => Deno.symlink("/nowhere/at-all", p),
      "file PATH",
    ],
    [
      "a worktree on another branch whose folder is gone",
      async (r, p) => {
        await r.git("worktree", "add", "-q", "-b", "other", p);
        await Deno.remove(p, { recursive: true });
      },
      "worktree PATH on other (its folder is gone)",
    ],
    [
      "a worktree on no branch",
      (r, p) => r.git("worktree", "add", "-q", "--detach", p),
      "worktree PATH, on no branch",
    ],
  ];
  await Promise.all(cases.map(async ([name, make, want]) => {
    await using r = await repos();
    const path = `${r.main}-198-short-title`;
    await make(r, path);
    const before = await r.state();
    assertStringIncludes(
      (await applied(r.tools(gh(OPEN))))!,
      `Already there:\n- ${want.replace("PATH", path)}\nNothing was created.`,
      name,
    );
    assertEquals(await r.state(), before, name);
  }));
});

Deno.test("AC4: a folder that appears just before creating stops it, and leaves no branch", async () => {
  await using r = await repos();
  const path = `${r.main}-198-short-title`;
  const tools = r.tools(gh(OPEN));
  const text = await applied({
    ...tools,
    git: async (args, limits) => {
      const ended = await tools.git(args, limits);
      if (args.includes("fetch")) await Deno.mkdir(path);
      return ended;
    },
  });
  assertStringIncludes(text!, `- folder ${path}\nNothing was created.`);
  assertEquals(await r.git("branch", "--list", "feature/*"), "");
});

Deno.test("AC4: a long list is cut, and says how many more there are", async () => {
  await using r = await repos();
  for (let i = 10; i < 23; i++) await r.git("branch", `198-b${i}`);
  const text = await checked(r.tools(gh(OPEN)));
  assertStringIncludes(text!, "- branch 198-b19, here\n- and 3 more\nNothing");
});

Deno.test("AC5: an issue that doesn't exist gives no items, with and without apply", async () => {
  await using r = await repos();
  const before = await r.state();
  const gone = { "repos/example-owner/my-repo/issues/7": { status: 410 } };
  for (const number of [7, 9999]) {
    assertEquals(await checked(r.tools(gh(gone)), number), null);
    assertEquals(await applied(r.tools(gh(gone)), number), null);
  }
  assertEquals(await r.state(), before);
});

Deno.test("AC5: an issue moved to another repo is not in this one; a renamed repo's is", async () => {
  await using r = await repos();
  const elsewhere = {
    repository_url: "https://api.github.com/repos/example-owner/new-name",
  };
  const paths: Record<string, Said> = {
    "repos/example-owner/my-repo/issues/198": issue(
      5,
      "Short title",
      elsewhere,
    ),
  };
  assertEquals(await applied(r.tools(gh(paths))), null);
  paths["repos/example-owner/my-repo/issues/198"] = issue(
    198,
    "Short title",
    elsewhere,
  );
  paths["repos/example-owner/my-repo"] = {
    status: 200,
    body: { full_name: "example-owner/new-name" },
  };
  assertStringIncludes(
    (await checked(r.tools(gh(paths))))!,
    "#198 Short title",
  );
});

Deno.test("AC5: a repo gh can't see is a failure, not a missing issue", async () => {
  await using r = await repos();
  const unseen = gh({ "repos/example-owner/my-repo": { status: 404 } });
  await assertRejects(
    () => checked(r.tools(unseen)),
    Error,
    "gh's login can't see example-owner/my-repo",
  );
});

Deno.test("AC6: a pull request's number is answered in its own sentence, with and without apply", async () => {
  await using r = await repos();
  const before = await r.state();
  const paths = {
    "repos/example-owner/my-repo/issues/198": issue(198, "A change", {
      pull_request: { url: "https://api.github.com/x" },
    }),
    "repos/example-owner/my-repo/issues/42": issue(42, "Another", {
      state: "closed",
      pull_request: {},
    }),
  };
  assertEquals(
    await checked(r.tools(gh(paths))),
    "#198 is a pull request, not an issue.",
  );
  assertEquals(
    await applied(r.tools(gh(paths)), 42),
    "#42 is a pull request, not an issue.",
  );
  assertEquals(await r.state(), before);
});

Deno.test("AC5, AC6: the issue settles it when origin gives no answer", async () => {
  await using r = await repos();
  const paths = {
    "repos/example-owner/my-repo/issues/198": issue(198, "A change", {
      pull_request: {},
    }),
  };
  const never: Runner = (_, { signal }) =>
    new Promise((_, reject) =>
      signal?.addEventListener("abort", () => reject(signal.reason))
    );
  const tools = instead(
    r.tools(gh(paths)),
    (line) => line.includes("ls-remote"),
    never,
  );
  assertStringIncludes((await checked(tools))!, "is a pull request");
  assertEquals(await checked(tools, 9999), null);
});

Deno.test("AC7: a closed issue says so, and apply creates nothing and says to reopen it first", async () => {
  await using r = await repos();
  const paths = {
    "repos/example-owner/my-repo/issues/42": issue(42, "Done", {
      state: "closed",
    }),
  };
  const before = await r.state();
  const want = (existing: string) =>
    `#42 Done (closed)
Branch: feature/42-done, from origin's main
Worktree: ${r.main}-42-done
${existing}
Nothing was created. #42 is closed: reopen it first.`;
  const none = want("No branch, worktree or folder for it exists yet.");
  assertEquals(await checked(r.tools(gh(paths)), 42), none);
  assertEquals(await applied(r.tools(gh(paths)), 42), none);
  assertEquals(await r.state(), before);
  await r.git("branch", "42-old");
  assertEquals(
    await applied(r.tools(gh(paths)), 42),
    want("Already there:\n- branch 42-old, here"),
  );
});

Deno.test("no GitHub origin: one sentence, and GitHub is not asked", async () => {
  await using r = await repos();
  const sentence =
    "This folder's origin is not a GitHub repository, so there is no issue to look up.";
  const at = (code: number, stdout: string): Tools =>
    instead(
      r.tools(() => Promise.reject(new Error("gh was asked"))),
      (line) => line === "remote get-url origin",
      () => Promise.resolve({ code, stdout, stderr: "", timedOut: false }),
    );
  for (
    const tools of [at(128, ""), at(2, ""), at(0, "https://gitlab.com/a/b\n")]
  ) {
    assertEquals(await checked(tools), sentence);
    assertEquals(await applied(tools), sentence);
  }
});

Deno.test("a clone whose git folder is elsewhere has no place beside it", async () => {
  await using r = await repos();
  const kept = `${r.root}/kept/thing.git`;
  await Deno.mkdir(`${r.root}/kept`);
  await git(
    r.root,
    "clone",
    "-q",
    `--separate-git-dir=${kept}`,
    `${r.root}/origin.git`,
    "sep",
  );
  await assertRejects(
    () => applied(r.tools(gh(OPEN), `${r.root}/sep`)),
    Error,
    "main checkout",
  );
  assertEquals([...Deno.readDirSync(`${r.root}/kept`)].length, 1);
});

Deno.test("a bare main repo gets its worktree beside it", async () => {
  await using r = await repos();
  await git(r.root, "clone", "-q", "--bare", "origin.git", "store.git");
  await applied(r.tools(gh(OPEN), `${r.root}/store.git`));
  assert((await Deno.stat(`${r.root}/store-198-short-title/file.txt`)).isFile);
});

Deno.test("origin gives no answer: it fails, and never says nothing exists", async () => {
  await using r = await repos();
  const before = await r.state();
  for (
    const [how, said] of [[silent, "in time"], [refused, "origin"]] as const
  ) {
    const tools = instead(
      r.tools(gh(OPEN)),
      (line) => line.includes("ls-remote"),
      how,
    );
    await assertRejects(() => checked(tools), Error, said);
    await assertRejects(() => applied(tools), Error, said);
  }
  const unnamed = instead(
    r.tools(gh(OPEN)),
    (line) => line.includes("ls-remote"),
    () => Promise.resolve({ code: 0, stdout: "", stderr: "", timedOut: false }),
  );
  await assertRejects(() => applied(unnamed), Error, "default branch");
  assertEquals(await r.state(), before);
});

Deno.test("a refused fetch creates nothing", async () => {
  await using r = await repos();
  const before = await r.state();
  const tools = instead(
    r.tools(gh(OPEN)),
    (line) => line.includes("fetch"),
    refused,
  );
  await assertRejects(() => applied(tools), Error, "could not fetch main");
  assertEquals(await r.state(), before);
});

Deno.test("a branch named feature is said to be in the way", async () => {
  await using r = await repos();
  await r.git("branch", "feature");
  await assertRejects(
    () => applied(r.tools(gh(OPEN))),
    Error,
    "a branch named feature is in the way",
  );
  assertEquals((await r.git("worktree", "list")).split("\n").length, 1);
});

Deno.test("a worktree git was stopped while making is not called created", async () => {
  await using r = await repos();
  const path = `${r.main}-198-short-title`;
  const tools = r.tools(gh(OPEN));
  // What git leaves when it is killed during the checkout.
  const killed: Runner = async (args, limits) => {
    await tools.git(args, limits);
    await r.git("worktree", "lock", "--reason", "initializing", path);
    await Deno.remove(`${path}/file.txt`);
    return { code: 137, stdout: "", stderr: "", timedOut: true };
  };
  const failed = await assertRejects(
    () =>
      applied(
        instead(tools, (line) => line.startsWith("worktree add"), killed),
      ),
    Error,
    "was not created",
  );
  assertStringIncludes(failed.message, `an incomplete worktree ${path}`);
});

Deno.test("a checkout that is really cut short is not called created", async () => {
  await using r = await repos();
  await r.git("config", "filter.slow.smudge", "sleep 20; cat");
  await Deno.mkdir(`${r.main}/.git/info`, { recursive: true });
  await Deno.writeTextFile(
    `${r.main}/.git/info/attributes`,
    "file.txt filter=slow\n",
  );
  const tools = r.tools(gh(OPEN));
  const from = Date.now();
  const failed = await assertRejects(
    () =>
      applied(instead(
        tools,
        (line) => line.startsWith("worktree add"),
        (args) => tools.git(args, { limitMs: 1_000 }),
      )),
    Error,
    "was not created",
  );
  assert(Date.now() - from < 10_000);
  assertStringIncludes(failed.message, "feature/198-short-title");
});

Deno.test("a branch git left without its worktree is named, and left", async () => {
  await using r = await repos();
  // A checkout that can't be done: git takes the worktree back, not the branch.
  await r.git("config", "filter.bad.smudge", "false");
  await r.git("config", "filter.bad.required", "true");
  await Deno.mkdir(`${r.main}/.git/info`, { recursive: true });
  await Deno.writeTextFile(
    `${r.main}/.git/info/attributes`,
    "file.txt filter=bad\n",
  );
  const failed = await assertRejects(
    () => applied(r.tools(gh(OPEN))),
    Error,
    "was not created",
  );
  assertStringIncludes(
    failed.message,
    "the branch feature/198-short-title without a worktree",
  );
  assertStringIncludes(
    await r.git("branch", "--list", "feature/*"),
    "feature/198-short-title",
  );
});

Deno.test("GitHub's failures are plain sentences", async () => {
  await using r = await repos();
  const cases: Array<[number, string, boolean, string]> = [
    [
      4,
      "To get started with GitHub CLI, please run: gh auth login",
      false,
      "not signed in",
    ],
    [1, "gh: Bad credentials (HTTP 401)", false, "not signed in"],
    [1, "gh: API rate limit exceeded (HTTP 403)", false, "rate limit"],
    [1, "error connecting to api.github.com", false, "could not read"],
    [1, "gh: Server Error (HTTP 502)", false, "could not read"],
    [143, "", true, "in time"],
  ];
  for (const [code, stderr, timedOut, want] of cases) {
    await assertRejects(
      () =>
        checked(
          r.tools(() =>
            Promise.resolve({ code, stdout: "", stderr, timedOut })
          ),
        ),
      Error,
      want,
    );
  }
  for (const body of [{}, { number: 198 }, "text"]) {
    await assertRejects(
      () =>
        checked(r.tools(gh({
          "repos/example-owner/my-repo/issues/198": { status: 200, body },
        }))),
      Error,
      "GitHub's answer",
    );
  }
});

Deno.test("a title can't do anything where it is shown", async () => {
  await using r = await repos();
  const paths = {
    "repos/example-owner/my-repo/issues/198": issue(
      198,
      "One\u001b[31m\ntwo\u202E ${{ vault.get(a, b) }}",
    ),
  };
  const text = await checked(r.tools(gh(paths)));
  assertEquals(
    text!.split("\n")[0],
    "#198 One[31m two $ {{ vault.get(a, b) }} (open)",
  );
});

Deno.test("an ssh origin is never asked for a passphrase, unless the user set their own ssh", async () => {
  for (const own of ["", "setting", "GIT_SSH"]) {
    await using r = await repos();
    if (own === "setting") {
      await r.git("config", "core.sshCommand", "ssh -i mine");
    }
    const asked: string[] = [];
    const tools = instead(
      r.tools(gh(OPEN)),
      (line) => line === "remote get-url origin",
      () =>
        Promise.resolve({
          code: 0,
          stdout: "git@github.com:example-owner/my-repo.git\n",
          stderr: "",
          timedOut: false,
        }),
    );
    await applied({
      ...tools,
      ownSsh: own === "GIT_SSH",
      git: (args, limits) => {
        if (args.some((a) => a === "ls-remote" || a === "fetch")) {
          asked.push(args.join(" "));
        }
        return tools.git(args, limits);
      },
    });
    assertEquals(asked.length, 2);
    for (const line of asked) {
      assertEquals(
        line.startsWith(
          "-c core.sshCommand=ssh -o BatchMode=yes -o ConnectTimeout=5 ",
        ),
        !own,
        line,
      );
    }
  }
});

/** Runs a method with a stand-in for swamp; gives what it wrote and logged. */
async function method(
  name: "run" | "check",
  args: Record<string, unknown>,
  tools: Tools,
) {
  const { behaviour } = await import("./issue_worktree.ts");
  const real = { ...behaviour };
  behaviour.run = (a, s) => run(a, s, tools);
  behaviour.check = (a, s) => check(a, s, tools);
  const written: Array<{ spec: string; name: string; data: unknown }> = [];
  const logged: string[] = [];
  const context = {
    globalArgs: {},
    repoDir: DESK,
    logger: {
      info: (message: string, props?: Record<string, unknown>) =>
        logged.push(message + JSON.stringify(props ?? {})),
    },
    writeResource: (
      spec: string,
      name: string,
      data: Record<string, unknown>,
    ) => {
      written.push({ spec, name, data });
      return Promise.resolve({ name });
    },
  };
  try {
    // deno-lint-ignore no-explicit-any
    await (model.methods[name].execute as any)(args, context);
  } finally {
    Object.assign(behaviour, real);
  }
  return { written, logged };
}

Deno.test("the methods keep their answers apart, each with its text", async () => {
  await using r = await repos();
  const checkKept = await method("check", { issue: 198 }, r.tools(gh(OPEN)));
  assertEquals(checkKept.written.map((w) => [w.spec, w.name]), [
    ["check", "check"],
  ]);
  const data = checkKept.written[0].data as { items: Array<{ text: string }> };
  assertEquals(
    data.items[0].text,
    `#198 Short title (open)\n${fresh(r, 198, "short-title")}`,
  );
  const missing = await method("check", { issue: 9 }, r.tools(gh(OPEN)));
  assertEquals((missing.written[0].data as { items: unknown[] }).items, []);
  const runKept = await method(
    "run",
    { issue: 198, apply: true },
    r.tools(gh(OPEN)),
  );
  assertEquals(runKept.written.map((w) => [w.spec, w.name]), [
    ["result", "result"],
  ]);
  // The person who runs the command sees the answer, not only its data.
  const texts = (kept: typeof checkKept) =>
    (kept.written[0].data as { items: Array<{ text: string }> }).items
      .map((i) => i.text);
  for (const kept of [checkKept, runKept]) {
    for (const line of texts(kept)[0].split("\n")) {
      assert(kept.logged.some((l) => l.includes(JSON.stringify(line))), line);
    }
  }
  assert(
    missing.logged.some((l) =>
      l.includes("That issue was not found in this repo.")
    ),
  );
  for (const kept of [checkKept, missing, runKept]) {
    for (const w of kept.written) {
      const spec = w.spec as "check" | "result";
      assert(model.resources[spec].schema.safeParse(w.data).success);
    }
  }
});

Deno.test("what is kept is clean too, and says where each branch is", async () => {
  await using r = await repos();
  const origin = `${r.root}/origin.git`;
  await git(origin, "branch", "198-${{x}}", "main");
  await git(origin, "branch", "198-here", "main");
  await r.git("worktree", "add", "-q", "-b", "198-here", `${r.root}/here`);
  const kept = await method("check", { issue: 198 }, r.tools(gh(OPEN)));
  assert(!JSON.stringify(kept).includes("${{"));
  const { items } = kept.written[0].data as {
    items: Array<{ existing: Array<Record<string, unknown>> }>;
  };
  assertEquals(items[0].existing.map((e) => [e.kind, e.here, e.onOrigin]), [
    ["worktree", true, true],
    ["branch", false, true],
  ]);
});

Deno.test("check has no apply, and an issue is 1 or more", () => {
  assertEquals(Object.keys(model.methods.check.arguments.shape), ["issue"]);
  for (const name of ["run", "check"] as const) {
    const given = model.methods[name].arguments;
    assert(!given.safeParse({ issue: 0 }).success);
    assert(!given.safeParse({ issue: -1 }).success);
    assert(given.safeParse({ issue: 1 }).success);
  }
});

Deno.test("origin's address and login are never shown, logged or kept", async () => {
  await using r = await repos();
  const seen: string[] = [];
  for (const args of [{ issue: 198 }, { issue: 9 }]) {
    seen.push(JSON.stringify(await method("check", args, r.tools(gh(OPEN)))));
  }
  for (const step of ["ls-remote", "fetch", "worktree add"]) {
    const tools = instead(
      r.tools(gh(OPEN)),
      (line) => line.includes(step),
      refused,
    );
    const failed = await assertRejects(
      () => method("run", { issue: 198, apply: true }, tools),
      Error,
    );
    seen.push(failed.message, String(failed.cause ?? ""), failed.stack ?? "");
  }
  for (const text of seen) assert(!/not-a-real-login|someone/.test(text), text);
});
