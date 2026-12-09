export function parseDateRange(from: unknown, before: unknown) {
  const start = typeof from === "string" ? new Date(from) : undefined;
  const end = typeof before === "string" ? new Date(before) : undefined;

  if (
    (from !== undefined && (!start || !Number.isFinite(start.getTime()))) ||
    (before !== undefined && (!end || !Number.isFinite(end.getTime()))) ||
    (start && end && start >= end)
  ) return null;

  return { start, end };
}
