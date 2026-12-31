/**
 * A page chunk that no longer exists: a deploy replaced the build this window
 * was opened with. Each browser words the failed import differently.
 */
export function isStaleBuildError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /dynamically imported module|importing a module script failed|unable to preload css|expected a javascript-or-wasm module script/i.test(
    message,
  );
}
