/**
 * Tests for the phrases the recipe answers.
 *
 * @module
 */
import { assertEquals } from "jsr:@std/assert@1.0.19";
import { parse } from "jsr:@std/yaml@1.0.10";

const file = new URL(
  "../../workflows/workflow-issue-worktree-recipe.yaml",
  import.meta.url,
);
const workflow = parse(await Deno.readTextFile(file)) as {
  tags: { puddlerouterRecipe: string };
  jobs: Array<{
    steps: Array<{ task: { methodName: string; inputs: unknown } }>;
  }>;
};
const tag = JSON.parse(workflow.tags.puddlerouterRecipe);
// The engine matches a whole turn, whatever its case.
const pattern = new RegExp(`^(?:${tag.pattern})$`, "i");
const pieces = (phrase: string) => pattern.exec(phrase)?.slice(1) ?? null;

Deno.test("recipe: the agreed phrases match, with or without a closing mark", () => {
  for (const mark of ["", "?", ".", "!", " ?"]) {
    for (const number of ["198", "42", "7", "123456"]) {
      assertEquals(pieces(`start #${number} in a new worktree${mark}`), [
        number,
      ]);
      assertEquals(pieces(`Start ${number} in a new Worktree${mark}`), [
        number,
      ]);
    }
  }
});

Deno.test("recipe: other turns go past it", () => {
  for (
    const phrase of [
      "start #198",
      "start in a new worktree",
      "start #abc in a new worktree",
      "start #0 in a new worktree",
      "start #198 in a new worktree and fix it",
      "please start #198 in a new worktree",
      "start #198 in a worktree",
      "start #198 and #42 in a new worktree",
      "start example-owner/my-repo#198 in a new worktree",
      "restart #198 in a new worktree",
    ]
  ) assertEquals(pieces(phrase), null, phrase);
});

Deno.test("recipe: it calls check, which can't create, and shows its text", () => {
  const steps = workflow.jobs.flatMap((job) => job.steps);
  assertEquals(steps.map((step) => step.task.methodName), ["check"]);
  assertEquals(steps[0].task.inputs, { issue: "${{ inputs.issue }}" });
  assertEquals(tag.dataName, "check");
  assertEquals(tag.inputs, { issue: { capture: 1, as: "int" } });
  assertEquals(tag.each, { path: "items", line: "{text}" });
  assertEquals(tag.template, "{lines}");
  assertEquals(tag.empty, "That issue was not found in this repo.");
});
