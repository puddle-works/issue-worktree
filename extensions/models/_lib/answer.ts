/**
 * The report as text.
 *
 * @module
 */
import type { Existing, Report } from "./look.ts";
import { clean, shellWord } from "./text.ts";

/** The most existing things that are listed; the data holds them all. */
const MOST = 10;
const LONGEST = 1000;

const show = (text: string) => clean(text, LONGEST);

function line(one: Existing): string {
  const gone = one.gone ? " (its folder is gone)" : "";
  switch (one.kind) {
    case "worktree":
      return one.branch
        ? `worktree ${show(one.path)} on ${show(one.branch)}${gone}`
        : `worktree ${show(one.path)}, on no branch${gone}`;
    case "branch": {
      const where = one.here && one.onOrigin
        ? "here and on origin"
        : one.here
        ? "here"
        : "on origin";
      return `branch ${show(one.branch)}, ${where}`;
    }
    default:
      return `${one.kind} ${show(one.path)}`;
  }
}

function existingLines(existing: Existing[]): string[] {
  if (!existing.length) {
    return ["No branch, worktree or folder for it exists yet."];
  }
  const more = existing.length - MOST;
  return [
    "Already there:",
    ...existing.slice(0, MOST).map((one) => `- ${line(one)}`),
    ...(more > 0 ? [`- and ${more} more`] : []),
  ];
}

/** The answer when there is no report; the recipe says the same. */
export const NOT_FOUND = "That issue was not found in this repo.";

/** `report` with every name and path in it safe to show. */
export function shown(report: Report): Report {
  return {
    ...report,
    path: show(report.path),
    base: show(report.base),
    existing: report.existing.map((one) => ({
      ...one,
      branch: show(one.branch),
      path: show(one.path),
    })),
  };
}

/** The answer for a report. `repoDir` is the swamp repo the command names. */
export function answer(report: Report, repoDir?: string): string {
  const { number, base, outcome } = report;
  if (outcome === "noRepository") {
    return "This folder's origin is not a GitHub repository, so there is no issue to look up.";
  }
  if (outcome === "pullRequest") {
    return `#${number} is a pull request, not an issue.`;
  }
  const from = `origin's ${show(base)}`;
  const head = [
    `#${number} ${report.title} (${report.state})`,
    `Branch: ${report.branch}, from ${from}`,
    `Worktree: ${show(report.path)}`,
  ];
  if (outcome === "created") {
    const at = report.commit.slice(0, 7);
    return [
      ...head,
      // A path that can't be shown as it is would make a cd that fails.
      `Created from ${from} at ${at}.${
        show(report.path) === report.path
          ? ` Next: cd ${shellWord(report.path)}`
          : ""
      }`,
      ...(report.problem
        ? [
          "git reported a problem while creating it, from a hook of this repo's for example: check the worktree before you use it.",
        ]
        : []),
    ].join("\n");
  }
  const found = [...head, ...existingLines(report.existing)];
  if (outcome === "closed") {
    found.push(
      `Nothing was created. #${number} is closed: reopen it first.`,
    );
  } else if (outcome === "exists") {
    found.push("Nothing was created.");
  } else {
    const where = !repoDir
      ? ""
      : show(repoDir) === repoDir
      ? ` --repo-dir ${shellWord(repoDir)}`
      : " --repo-dir <your swamp repo>";
    found.push(
      "Nothing was created. To create both, run this in the same folder:",
      `swamp workflow run @puddleworks/issue-worktree${where} --input issue=${number} --input apply=true`,
    );
  }
  return found.join("\n");
}
