/**
 * What git says of the current folder's repo and of its origin.
 *
 * An address can hold a login, and git's own error text can hold an address,
 * so neither leaves this file: only owner/name does.
 *
 * @module
 */
import type { Ended, Limits, Runner, Tools } from "./run.ts";

const NAME = String.raw`([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$`;
const ADDRESSES = [
  new RegExp(
    String.raw`^https:\/\/(?:[^/?#\\]*@)?github\.com(?::443)?\/${NAME}`,
    "i",
  ),
  new RegExp(
    String
      .raw`^ssh:\/\/(?:[^/?#\\]*@)?(?:github\.com(?::22)?|ssh\.github\.com:443)\/${NAME}`,
    "i",
  ),
  new RegExp(String.raw`^(?:[^/@:]+@)?github\.com:\/?${NAME}`, "i"),
];

/** owner/name for an address on github.com, null for any other. */
export function repoOf(address: string): string | null {
  for (const form of ADDRESSES) {
    const parts = form.exec(address)?.slice(1);
    if (!parts) continue;
    if (parts.some((p) => /^\.+$/.test(p) || p === ".git")) return null;
    return parts.join("/");
  }
  return null;
}

/** One entry of `git worktree list`. */
export interface Worktree {
  path: string;
  head: string;
  /** Without `refs/heads/`; empty when it is on no branch. */
  branch: string;
  bare: boolean;
  /** Also while git is still making it. */
  locked: boolean;
}

const HEADS = "refs/heads/";
const short = (ref: string) =>
  ref.startsWith(HEADS) ? ref.slice(HEADS.length) : "";

/** The entries of `git worktree list --porcelain -z`. */
export function parseWorktrees(listed: string): Worktree[] {
  return listed.split("\0\0").filter((entry) => entry !== "").map((entry) => {
    const lines = entry.split("\0");
    const after = (word: string) =>
      lines.find((line) => line.startsWith(`${word} `))
        ?.slice(word.length + 1) ?? "";
    return {
      path: after("worktree"),
      head: after("HEAD"),
      branch: short(after("branch")),
      bare: lines.includes("bare"),
      locked: lines.some((line) => /^locked(?: |$)/.test(line)),
    };
  });
}

/** Origin's default branch (null when it names none) and all its branches. */
export function parseOrigin(
  listed: string,
): { trunk: string | null; branches: string[] } {
  const lines = listed.split("\n").map((line) => line.split("\t"));
  const named = lines.find(([value, name]) =>
    name === "HEAD" && value.startsWith("ref: ")
  );
  return {
    trunk: named ? short(named[0].slice("ref: ".length)) || null : null,
    branches: lines.map(([, name]) => short(name ?? "")).filter((b) => b),
  };
}

function inTime(ended: Ended, what: string): Ended {
  if (ended.timedOut) throw new Error(`git did not ${what} in time.`);
  return ended;
}

/** Origin's repository on GitHub (null when it has none), and how to reach it. */
export async function origin(
  { git, ownSsh }: Tools,
  limits: Limits,
): Promise<{ repo: string | null; transport: string[] }> {
  const named = inTime(
    await git(["remote", "get-url", "origin"], limits),
    "name this folder's origin",
  );
  const address = named.code === 0 ? named.stdout.trim() : "";
  const repo = repoOf(address);
  if (repo === null || ownSsh || /^https:/i.test(address)) {
    return { repo, transport: [] };
  }
  // ssh asks on the terminal itself, and can wait on after git was stopped, so
  // it is told not to, unless the user
  // set up an ssh command of their own. GIT_SSH_COMMAND wins over this setting.
  const own = await git(["config", "--get", "core.sshCommand"], limits);
  return {
    repo,
    transport: own.code === 1
      ? ["-c", "core.sshCommand=ssh -o BatchMode=yes -o ConnectTimeout=5"]
      : [],
  };
}

/** This repo's worktrees, the main checkout first. */
export async function worktrees(
  git: Runner,
  limits: Limits,
): Promise<Worktree[]> {
  const ended = inTime(
    await git(["worktree", "list", "--porcelain", "-z"], limits),
    "list this repo's worktrees",
  );
  if (ended.code !== 0) {
    throw new Error(
      "git could not list this repo's worktrees. It must be version 2.36 or newer.",
    );
  }
  return parseWorktrees(ended.stdout);
}

/** This repo's own branches. */
export async function localBranches(
  git: Runner,
  limits: Limits,
): Promise<string[]> {
  const ended = inTime(
    await git(["for-each-ref", "--format=%(refname)", "refs/heads"], limits),
    "list this repo's branches",
  );
  if (ended.code !== 0) {
    throw new Error("git could not list this repo's branches.");
  }
  return ended.stdout.split("\n").map(short).filter((b) => b);
}

/** Origin's default branch and its branches, asked of origin itself. */
export async function askOrigin(
  git: Runner,
  transport: string[],
  limits: Limits,
): Promise<{ trunk: string; branches: string[] }> {
  const ended = await git([
    ...transport,
    "ls-remote",
    "--symref",
    "origin",
    "HEAD",
    "refs/heads/*",
  ], limits);
  if (ended.timedOut) {
    throw new Error(
      "origin did not answer in time, so what exists there is not known.",
    );
  }
  if (ended.code !== 0) {
    throw new Error(
      "git could not read origin, so what exists there is not known. Try: git ls-remote origin",
    );
  }
  const { trunk, branches } = parseOrigin(ended.stdout);
  if (trunk === null) throw new Error("origin names no default branch.");
  return { trunk, branches };
}
