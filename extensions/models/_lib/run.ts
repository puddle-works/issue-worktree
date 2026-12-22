/**
 * Runs a command without a shell, with a time limit, and never lets it ask
 * for anything.
 *
 * @module
 */

/** How a command ended. */
export interface Ended {
  code: number;
  stdout: string;
  /** For finding the reason only: git's can hold a login, so it is never shown. */
  stderr: string;
  /** It was stopped at its time limit. */
  timedOut: boolean;
}

/** What a run may take. */
export interface Limits {
  limitMs: number;
  /** Its output isn't wanted, so nothing it leaves running is waited for. */
  silent?: boolean;
  /** Ends the run early when its answer isn't needed any more. */
  signal?: AbortSignal;
}

/** Runs one command with these arguments. */
export type Runner = (args: string[], limits: Limits) => Promise<Ended>;

/** The commands this extension runs. */
export interface Tools {
  git: Runner;
  gh: Runner;
  /** The user names an ssh program of their own in GIT_SSH. */
  ownSsh?: boolean;
}

/** Where a command runs; tests point it at their own folders. */
export interface Place {
  cwd?: string;
  env?: Record<string, string>;
}

/** How long a stopped command gets to tidy up before it is ended outright. */
const GRACE_MS = 1_500;

const QUIET = {
  git: {
    // English, so that a reason can be recognised.
    LC_ALL: "C",
    // No question about a login, on the terminal or in a window.
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "",
  },
  gh: {
    GH_PROMPT_DISABLED: "1",
    GH_NO_UPDATE_NOTIFIER: "1",
    GH_PAGER: "cat",
    NO_COLOR: "1",
  },
};
const MISSING = {
  git: "git was not found on PATH.",
  gh:
    "gh, GitHub's command line tool, was not found on PATH. Install it and sign in with: gh auth login",
};

/** Collects what a stream gives, up to where it is when `text` is asked for. */
function collect(stream: ReadableStream<Uint8Array> | null) {
  if (!stream) {
    return {
      done: Promise.resolve(),
      stop: () => {},
      text: () => Promise.resolve(""),
    };
  }
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  const done = (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      chunks.push(value);
    }
  })().catch(() => {});
  return {
    done,
    stop: () => void reader.cancel().catch(() => {}),
    text: () => new Blob(chunks as BlobPart[]).text(),
  };
}

function start(
  tool: "git" | "gh",
  args: string[],
  place: Place,
  silent: boolean,
): Deno.ChildProcess {
  const options = {
    args,
    cwd: place.cwd,
    env: { ...QUIET[tool], ...place.env },
    stdin: "null",
    stdout: silent ? "null" : "piped",
    stderr: silent ? "null" : "piped",
  } as const;
  try {
    return tool === "git"
      // swamp-quality-ignore deno-command: git is how the current folder's repo is read and its worktree made; arguments are a list, never a shell line
      ? new Deno.Command("git", options).spawn()
      // swamp-quality-ignore deno-command: the issue is read with the user's own gh login; arguments are a list, never a shell line
      : new Deno.Command("gh", options).spawn();
  } catch (error) {
    throw new Error(
      error instanceof Deno.errors.NotFound
        ? MISSING[tool]
        : `${tool} could not be run.`,
    );
  }
}

function runner(tool: "git" | "gh", place: Place): Runner {
  return async (args, { limitMs, silent = false, signal }) => {
    signal?.throwIfAborted();
    const child = start(tool, args, place, silent);
    const out = collect(silent ? null : child.stdout);
    const err = collect(silent ? null : child.stderr);
    let timedOut = false;
    let giveUp = () => {};
    const givenUp = new Promise<void>((done) => giveUp = done);
    let grace: ReturnType<typeof setTimeout> | undefined;
    const kill = (how: Deno.Signal) => {
      try {
        child.kill(how);
      } catch {
        // It has just ended by itself.
      }
    };
    // SIGTERM first: git then takes back a worktree it hasn't finished.
    const stop = () => {
      if (grace !== undefined) return;
      kill("SIGTERM");
      grace = setTimeout(() => {
        kill("SIGKILL");
        giveUp();
      }, GRACE_MS);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, limitMs);
    signal?.addEventListener("abort", stop);
    try {
      const { code } = await child.status;
      // A process it started can keep its output open after it has ended.
      if (timedOut || signal?.aborted) giveUp();
      await Promise.race([Promise.all([out.done, err.done]), givenUp]);
      signal?.throwIfAborted();
      return {
        code,
        stdout: await out.text(),
        stderr: await err.text(),
        timedOut,
      };
    } finally {
      clearTimeout(timer);
      clearTimeout(grace);
      signal?.removeEventListener("abort", stop);
      out.stop();
      err.stop();
    }
  };
}

/** Runs git. */
export function gitRunner(place: Place = {}): Runner {
  return runner("git", place);
}

/** Runs gh, GitHub's command line tool. */
export function ghRunner(place: Place = {}): Runner {
  return runner("gh", place);
}
