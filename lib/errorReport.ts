// Decides which browser errors are worth sending to our own small error log (the report_error function in the database).
// Connection problems and browser noise are skipped: they say nothing about a bug, and the log is capped.
const NOISE = /failed to fetch|network|load failed|fetch failed|offline|resizeobserver|script error|aborterror|the operation was aborted|chunkloaderror|loading chunk/i;

export function worthReporting(message: string | undefined, seen: Set<string>, max = 5): boolean {
  const m = (message ?? "").trim();
  if (!m || NOISE.test(m) || seen.has(m) || seen.size >= max) return false;
  seen.add(m);
  return true;
}

// invite codes let anyone view a trip, so they (and ids) never go into the error log
export const redact = (s: string) => s.replace(/\/join([/#])[^/?#\s"')]+/g, "/join$1:code").replace(/[0-9a-f-]{36}/g, ":id");
