/**
 * The names an issue's branch and worktree get, and which branches are an
 * issue's. Nothing here reads anything.
 *
 * @module
 */

/** The most characters of a title that go into a name. */
const LONGEST = 40;

/** The title as a short piece of a branch name; empty when nothing is left of it. */
export function slug(title: string): string {
  const words = title.normalize("NFKD")
    .replace(/[\p{M}'\u2018\u2019`]/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  if (words.length <= LONGEST) return words;
  // One more character shows whether the cut falls at the end of a word.
  const end = words.slice(0, LONGEST + 1).lastIndexOf("-");
  return words.slice(0, end > 0 ? end : LONGEST);
}

function numbered(issue: number, title: string): string {
  const words = slug(title);
  return words ? `${issue}-${words}` : `${issue}`;
}

/** The branch for an issue, such as `feature/198-short-title`. */
export function branchFor(issue: number, title: string): string {
  return `feature/${numbered(issue, title)}`;
}

/** The worktree's path, beside the main checkout and named after its folder. */
export function pathFor(
  main: string,
  bare: boolean,
  issue: number,
  title: string,
): string {
  const folder = bare ? main.replace(/(?<=[^/])\.git$/, "") : main;
  return `${folder}-${numbered(issue, title)}`;
}

/**
 * Whether a branch is this issue's, by its name: after its last slash comes
 * the number, on its own or before a hyphen, with or without `issue-` in front.
 */
export function isForIssue(branch: string, issue: number): boolean {
  const last = branch.slice(branch.lastIndexOf("/") + 1);
  return new RegExp(`^(?:issue-)?${issue}(?:-|$)`, "i").test(last);
}
