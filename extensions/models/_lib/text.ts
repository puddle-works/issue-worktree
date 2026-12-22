/**
 * Makes text from elsewhere safe to show, and paths safe to paste.
 *
 * @module
 */

/**
 * `text` as one line that can't do anything where it is shown: no control,
 * invisible or text-direction characters, no swamp expression, and at most
 * `max` characters.
 */
export function clean(text: string, max: number): string {
  const line = text.replace(/\s+/gu, " ").replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replaceAll("${{", "$ {{").trim();
  const chars = [...line];
  return chars.length > max ? `${chars.slice(0, max).join("")}…` : line;
}

/** Whether two paths name one place: an accent can be written in two ways. */
export function samePath(a: string, b: string): boolean {
  return a.normalize("NFC") === b.normalize("NFC");
}

/** `text` as one word of a shell command. */
export function shellWord(text: string): string {
  return /^[\w./:@%+=,-]+$/.test(text)
    ? text
    : `'${text.replaceAll("'", `'\\''`)}'`;
}
