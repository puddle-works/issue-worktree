/**
 * Creates the branch and the worktree. The only file that changes a repo, and
 * it only adds: nothing here forces, resets, removes, deletes or pushes.
 *
 * @module
 */
import { localBranches, origin, worktrees } from "./git.ts";
import { inTheWay, type Report } from "./look.ts";
import type { Tools } from "./run.ts";
import { clean, samePath } from "./text.ts";

const MINUTE = 60_000;
const READ = { limitMs: 10_000 };
const FETCH = { limitMs: 2 * MINUTE, silent: true };
const ADD = { limitMs: 5 * MINUTE, silent: true };

/** Creates them when the report says they can be; else gives the report back. */
export async function create(
  report: Report,
  tools: Tools,
): Promise<Report> {
  if (report.outcome !== "ready") return report;
  const { git } = tools;
  const { branch, path, base } = report;
  const tracking = `refs/remotes/origin/${base}`;
  const { transport } = await origin(tools, READ);
  const fetched = await git([
    ...transport,
    "fetch",
    "--quiet",
    "--no-tags",
    "--no-recurse-submodules",
    "origin",
    `+refs/heads/${base}:${tracking}`,
  ], FETCH);
  if (fetched.code !== 0 || fetched.timedOut) {
    throw new Error(
      `git could not fetch ${
        clean(base, 200)
      } from origin, so nothing was created.`,
    );
  }
  const newest = await git(
    ["rev-parse", "--verify", "--quiet", `${tracking}^{commit}`],
    READ,
  );
  const commit = newest.stdout.trim();
  if (newest.code !== 0 || !commit) {
    throw new Error(
      `git could not find ${
        clean(base, 200)
      } after fetching it, so nothing was created.`,
    );
  }
  // git makes the branch before it looks at the path, and leaves it behind.
  const existing = await inTheWay(path, await worktrees(git, READ));
  if (existing.length) return { ...report, outcome: "exists", existing };

  const added = await git(
    ["worktree", "add", "--quiet", "--no-track", "-b", branch, path, commit],
    ADD,
  );
  // git's exit code also fails for a hook's sake, so its list decides.
  // Found by its branch, which is new: git can write the path's accents another way.
  const there = (await worktrees(git, READ))
    .find((tree) => tree.branch === branch);
  const done = there && samePath(there.path, path) && there.head === commit &&
    !there.locked && (await inTheWay(there.path, [])).length > 0;
  if (done) {
    const problem = added.code !== 0 || added.timedOut;
    return { ...report, outcome: "created", path: there.path, commit, problem };
  }
  throw new Error(await whyNot(branch, path, there !== undefined, git));
}

/** That it wasn't created, and what git left of it. */
async function whyNot(
  branch: string,
  path: string,
  listed: boolean,
  git: Tools["git"],
): Promise<string> {
  const failed = "The worktree was not created.";
  if (listed) {
    return `${failed} git left an incomplete worktree ${
      clean(path, 1000)
    } and the branch ${branch}. Look at them, and remove them before trying again.`;
  }
  const local = await localBranches(git, READ);
  if (local.includes(branch)) {
    return `${failed} There is now the branch ${branch} without a worktree. Delete it before trying again.`;
  }
  if (local.includes("feature")) {
    return `${failed} git can't make ${branch}, because a branch named feature is in the way.`;
  }
  return `${failed} git refused it, and left nothing behind.`;
}
