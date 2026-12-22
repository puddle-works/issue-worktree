/**
 * Tests of running a command: its limit, its early end and its settings.
 *
 * @module
 */
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1.0.19";
import { ENV } from "./_lib/fixture_test.ts";
import { gitRunner } from "./_lib/run.ts";

const sleeper = (seconds: number) => [
  "-c",
  `alias.wait=!sleep ${seconds}`,
  "wait",
];

Deno.test("run: a command is stopped at its limit", async () => {
  const git = gitRunner({ env: ENV });
  const from = Date.now();
  const ended = await git(sleeper(20), { limitMs: 300 });
  assertEquals(ended.timedOut, true);
  assert(ended.code !== 0);
  assert(Date.now() - from < 5_000);
});

Deno.test("run: a command is ended when its answer isn't needed", async () => {
  const git = gitRunner({ env: ENV });
  const stop = new AbortController();
  const from = Date.now();
  const running = git(sleeper(20), { limitMs: 20_000, signal: stop.signal });
  setTimeout(() => stop.abort(), 200);
  await assertRejects(() => running);
  assert(Date.now() - from < 5_000);
});

Deno.test("run: git speaks English, and can't ask for a login", async () => {
  const git = gitRunner({ env: ENV });
  const ended = await git([
    "-c",
    "alias.show-env=!echo $LC_ALL/$GIT_TERMINAL_PROMPT/${GIT_ASKPASS-unset}",
    "show-env",
  ], { limitMs: 10_000 });
  assertEquals(ended.stdout.trim(), "C/0/");
});
