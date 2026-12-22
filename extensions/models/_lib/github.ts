/**
 * Reads an issue with `gh api --method GET`. Nothing here can send anything
 * but a read.
 *
 * @module
 */
import { z } from "npm:zod@4";
import type { Limits, Runner } from "./run.ts";

/** An issue of this repo, or that the number is a pull request's. */
export type Found =
  | { kind: "issue"; title: string; state: "open" | "closed" }
  | { kind: "pullRequest" };

const Issue = z.object({
  title: z.string(),
  state: z.enum(["open", "closed"]),
  repository_url: z.string(),
  pull_request: z.unknown().optional(),
});
const Repo = z.object({ full_name: z.string() });

/** One GET; null when GitHub has nothing there that gh's login can see. */
async function get<T>(
  gh: Runner,
  path: string,
  shape: z.ZodType<T>,
  limits: Limits,
): Promise<T | null> {
  const ended = await gh([
    "api",
    "--hostname",
    "github.com",
    "--method",
    "GET",
    path,
  ], limits);
  if (ended.timedOut) throw new Error("GitHub did not answer in time.");
  if (ended.code !== 0) {
    const status = Number(/\(HTTP (\d{3})\)/.exec(ended.stderr)?.[1] ?? 0);
    if (status === 404 || status === 410) return null;
    if (ended.code === 4 || status === 401) {
      throw new Error(
        "gh is not signed in to GitHub. Sign in with: gh auth login",
      );
    }
    if (status === 429 || /rate limit/i.test(ended.stderr)) {
      throw new Error(
        "GitHub's rate limit for gh's account is used up. Try again later.",
      );
    }
    throw new Error(
      `gh could not read GitHub${status ? ` (HTTP ${status})` : ""}.`,
    );
  }
  try {
    return shape.parse(JSON.parse(ended.stdout));
  } catch {
    throw new Error("GitHub's answer could not be understood.");
  }
}

/** What the number is in this repo; null when it is nothing here. */
export async function readIssue(
  gh: Runner,
  repo: string,
  number: number,
  limits: Limits,
): Promise<Found | null> {
  const issue = await get(gh, `repos/${repo}/issues/${number}`, Issue, limits);
  if (issue?.pull_request) return { kind: "pullRequest" };
  const from = issue &&
    /\/repos\/([^/]+\/[^/]+)$/.exec(issue.repository_url)?.[1].toLowerCase();
  if (!issue || from !== repo.toLowerCase()) {
    // Not there, or from a repo of another name: it was moved, or this repo was renamed.
    const here = await get(gh, `repos/${repo}`, Repo, limits);
    if (!here) {
      throw new Error(
        `gh's login can't see ${repo} on GitHub. Check it with: gh auth status`,
      );
    }
    if (!issue || from !== here.full_name.toLowerCase()) return null;
  }
  return { kind: "issue", title: issue.title, state: issue.state };
}
