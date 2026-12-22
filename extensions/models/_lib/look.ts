/**
 * Looks at an issue and at what exists for it, and creates nothing.
 *
 * @module
 */
import { z } from "npm:zod@4";
import {
  askOrigin,
  localBranches,
  origin,
  type Worktree,
  worktrees,
} from "./git.ts";
import { readIssue } from "./github.ts";
import { branchFor, isForIssue, pathFor } from "./names.ts";
import type { Limits, Tools } from "./run.ts";
import { clean, samePath } from "./text.ts";

/** Something that is already there for the issue, or in its worktree's place. */
export const ExistingSchema = z.object({
  kind: z.enum(["worktree", "branch", "folder", "file"]),
  /** The branch; empty for a folder or file, or a worktree on no branch. */
  branch: z.string(),
  /** The worktree's, folder's or file's path; empty for a branch without a worktree. */
  path: z.string(),
  /** The branch is in this repo. */
  here: z.boolean(),
  /** The branch is on origin. */
  onOrigin: z.boolean(),
  /** The worktree's folder is gone, though git still lists it. */
  gone: z.boolean(),
});
/** Something that is already there. */
export type Existing = z.infer<typeof ExistingSchema>;

/** What was found, and what was done. */
export const ReportSchema = z.object({
  outcome: z.enum([
    "ready",
    "exists",
    "closed",
    "created",
    "pullRequest",
    "noRepository",
  ]),
  repo: z.string().describe("owner/name on GitHub; empty when there is none."),
  number: z.number().int(),
  title: z.string(),
  state: z.enum(["open", "closed", ""]),
  branch: z.string().describe("The branch it would get, or got."),
  path: z.string().describe("The worktree's path it would get, or got."),
  base: z.string().describe("Origin's default branch."),
  commit: z.string().describe("Where a created branch starts; else empty."),
  problem: z.boolean().describe(
    "git reported a problem, though it created the worktree.",
  ),
  existing: z.array(ExistingSchema),
});
/** What was found, and what was done. */
export type Report = z.infer<typeof ReportSchema>;

/** How long looking may take: the router gives up on a phrase at 10 s. */
const LOOK_MS = 7_000;
const LONGEST_TITLE = 200;

async function onDisk(path: string): Promise<Deno.FileInfo | null> {
  try {
    // Not followed, so a link to nothing counts too.
    return await Deno.lstat(path);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return null;
    throw new Error("The folder beside the main checkout could not be read.");
  }
}

async function asExisting(tree: Worktree): Promise<Existing> {
  return {
    kind: "worktree",
    branch: tree.branch,
    path: tree.path,
    here: tree.branch !== "",
    onOrigin: false,
    gone: await onDisk(tree.path) === null,
  };
}

/** What is in the way at `path`: a worktree git lists there, or anything on disk. */
export async function inTheWay(
  path: string,
  trees: Worktree[],
): Promise<Existing[]> {
  const listed = trees.filter((tree) => samePath(tree.path, path));
  if (listed.length) return await Promise.all(listed.map(asExisting));
  const there = await onDisk(path);
  if (!there) return [];
  return [{
    kind: there.isDirectory ? "folder" : "file",
    branch: "",
    path,
    here: false,
    onOrigin: false,
    gone: false,
  }];
}

/** The main checkout: the first of a repo's worktrees. */
async function mainOf(trees: Worktree[]): Promise<Worktree> {
  const main = trees[0];
  // For a submodule, or a git folder kept elsewhere, git names that folder.
  if (!main || (!main.bare && !await onDisk(`${main.path}/.git`))) {
    throw new Error(
      "git doesn't say where this repo's main checkout is (a submodule, or a clone whose git folder is kept elsewhere), so there is no place beside it for a worktree.",
    );
  }
  return main;
}

const NOTHING = {
  repo: "",
  title: "",
  state: "",
  branch: "",
  path: "",
  base: "",
  commit: "",
  problem: false,
  existing: [],
} as const;

/** The report on an issue; null when it isn't in this repo. */
export async function look(
  number: number,
  tools: Tools,
  limitMs: number = LOOK_MS,
): Promise<Report | null> {
  const { git, gh } = tools;
  const end = Date.now() + limitMs;
  const stop = new AbortController();
  const limits = (): Limits => ({
    limitMs: Math.max(1, end - Date.now()),
    signal: stop.signal,
  });
  const { repo, transport } = await origin(tools, limits());
  if (repo === null) {
    return { ...NOTHING, existing: [], number, outcome: "noRepository" };
  }
  const asked = askOrigin(git, transport, limits());
  // The issue is settled first; origin's failure is only heard after it.
  asked.catch(() => {});
  try {
    const found = await readIssue(gh, repo, number, limits());
    if (!found) return null;
    if (found.kind === "pullRequest") {
      return { ...NOTHING, existing: [], number, repo, outcome: "pullRequest" };
    }
    const [trees, local, { trunk, branches }] = await Promise.all([
      worktrees(git, limits()),
      localBranches(git, limits()),
      asked,
    ]);
    const main = await mainOf(trees);
    const path = pathFor(main.path, main.bare, number, found.title);
    const ours = (name: string) => isForIssue(name, number);
    const ourTrees = trees.filter((tree) => ours(tree.branch));
    const inTrees = new Set(ourTrees.map((tree) => tree.branch));
    const names = [...new Set([...local, ...branches])]
      .filter((name) => ours(name) && !inTrees.has(name)).sort();
    const existing = [
      ...await Promise.all(ourTrees.map(asExisting)),
      ...names.map((branch): Existing => ({
        kind: "branch",
        branch,
        path: "",
        here: local.includes(branch),
        onOrigin: false,
        gone: false,
      })),
      ...await inTheWay(path, trees.filter((tree) => !ourTrees.includes(tree))),
    ].filter((one, i, all) =>
      // A listed worktree at the path is also a folder there.
      one.kind !== "folder" ||
      !all.slice(0, i).some((o) => samePath(o.path, one.path))
    ).map((one) => ({ ...one, onOrigin: branches.includes(one.branch) }));
    return {
      ...NOTHING,
      outcome: found.state === "closed"
        ? "closed"
        : existing.length
        ? "exists"
        : "ready",
      repo,
      number,
      title: clean(found.title, LONGEST_TITLE),
      state: found.state,
      branch: branchFor(number, found.title),
      path,
      base: trunk,
      existing,
    };
  } finally {
    stop.abort();
  }
}
