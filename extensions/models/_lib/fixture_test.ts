/**
 * Real git repos in a temporary folder, with a bare `origin` standing in for
 * GitHub, and a stand-in for gh. No tests here; the other test files use it.
 *
 * @module
 */
import { type Ended, gitRunner, type Runner, type Tools } from "./run.ts";

/** Keeps the machine's own git settings out of the tests. */
export const ENV = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};
const PLENTY = { limitMs: 60_000 };

/** Runs git in `cwd`; throws when it fails. */
export async function git(cwd: string, ...args: string[]): Promise<string> {
  const { code, stdout, stderr } = await new Deno.Command("git", {
    args,
    cwd,
    env: ENV,
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
  }).output();
  const text = new TextDecoder();
  if (code !== 0) {
    throw new Error(`git ${args.join(" ")}: ${text.decode(stderr)}`);
  }
  return text.decode(stdout).trim();
}

/** What gh says for one path. */
export type Said = { status: number; body?: unknown };

/** An issue as GitHub's API gives it. */
export function issue(
  number: number,
  title: string,
  more: Record<string, unknown> = {},
): Said {
  return {
    status: 200,
    body: {
      number,
      title,
      state: "open",
      repository_url: "https://api.github.com/repos/example-owner/my-repo",
      ...more,
    },
  };
}

/** A stand-in for gh that answers these paths, and 404 for any other. */
export function gh(paths: Record<string, Said>): Runner {
  return (args) => {
    const path = args.at(-1)!;
    const said = paths[path] ??
      (path === "repos/example-owner/my-repo"
        ? { status: 200, body: { full_name: "example-owner/my-repo" } }
        : { status: 404 });
    const ok = said.status === 200;
    return Promise.resolve({
      code: ok ? 0 : 1,
      stdout: JSON.stringify(said.body ?? {}),
      stderr: ok ? "" : `gh: Something (HTTP ${said.status})`,
      timedOut: false,
    });
  };
}

/** The repos one test works in. */
export interface Repos {
  root: string;
  /** The main checkout, with uncommitted changes of its own. */
  main: string;
  /** Runs `args` in the main checkout. */
  git: (...args: string[]) => Promise<string>;
  /** Every command line that was run through `tools`. */
  ran: string[];
  /** The tools as run in `cwd`, the main checkout when left out. */
  tools: (ghRunner: Runner, cwd?: string) => Tools;
  /** What git holds and what is on disk, to compare before and after. */
  state: () => Promise<string>;
  [Symbol.asyncDispose]: () => Promise<void>;
}

/** The address `git remote get-url origin` is said to give. */
export const ADDRESS =
  "https://someone:not-a-real-login@github.com/example-owner/my-repo.git";

/** Makes the repos. The main checkout is one commit behind origin. */
export async function repos(
  trunk = "main",
  prefix = "issue-worktree-",
): Promise<Repos> {
  const root = await Deno.realPath(await Deno.makeTempDir({ prefix }));
  const seed = `${root}/seed`;
  const main = `${root}/my-repo`;
  await git(root, "init", "-q", "-b", trunk, seed);
  await Deno.writeTextFile(`${seed}/file.txt`, "one\n");
  await git(seed, "add", ".");
  await git(seed, "commit", "-q", "-m", "one");
  await git(root, "clone", "-q", "--bare", seed, "origin.git");
  await git(root, "clone", "-q", `${root}/origin.git`, main);
  await Deno.writeTextFile(`${seed}/file.txt`, "two\n");
  await git(seed, "commit", "-q", "-a", "-m", "two");
  // origin moves on without the main checkout knowing.
  await git(`${root}/origin.git`, "fetch", "-q", seed, `+${trunk}:${trunk}`);
  await Deno.remove(seed, { recursive: true });
  await Deno.writeTextFile(`${main}/file.txt`, "my own change\n");
  await Deno.writeTextFile(`${main}/new.txt`, "my own file\n");
  const ran: string[] = [];
  return {
    root,
    main,
    ran,
    git: (...args) => git(main, ...args),
    tools: (ghRunner, cwd = main) => {
      const real = gitRunner({ cwd, env: ENV });
      return {
        git: (args, limits): Promise<Ended> => {
          ran.push(`git ${args.join(" ")}`);
          // git gives the folder of the local origin; the rest is real.
          return args.join(" ") === "remote get-url origin"
            ? Promise.resolve({
              code: 0,
              stdout: `${ADDRESS}\n`,
              stderr: "",
              timedOut: false,
            })
            : real(args, limits);
        },
        gh: (args, limits) => {
          ran.push(`gh ${args.join(" ")}`);
          return ghRunner(args, limits);
        },
      };
    },
    state: async () => {
      const folders: string[] = [];
      for await (const entry of Deno.readDir(root)) folders.push(entry.name);
      return [
        await git(main, "for-each-ref"),
        await git(main, "worktree", "list", "--porcelain"),
        await git(main, "config", "--local", "--list"),
        await git(main, "status", "--porcelain"),
        await git(`${root}/origin.git`, "for-each-ref"),
        folders.sort().join(" "),
      ].join("\n--\n");
    },
    [Symbol.asyncDispose]: () => Deno.remove(root, { recursive: true }),
  };
}

export { PLENTY };
