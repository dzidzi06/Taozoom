export function getBurnStatus(operationCount: number, complete: boolean): "green" | "yellow" | "red" | "unknown" {
  if (!complete || !Number.isInteger(operationCount) || operationCount < 0) return "unknown";
  if (operationCount > 2) return "green";
  if (operationCount >= 1) return "yellow";
  return "red";
}

export function uniqueBurnOperations(rows: any[]): Array<any> {
  const unique = new Map<string, any>();
  for (const row of rows) {
    const key = String(
      row?.extrinsic_id || row?.extrinsic_hash ||
      (row?.height != null && row?.extrinsic_index != null
        ? String(row.height) + ":" + String(row.extrinsic_index)
        : row?.id || "")
    ).trim();
    if (!key) continue;
    if (!unique.has(key)) unique.set(key, { ...row, operation_key: key });
  }
  return [...unique.values()];
}

export function getRetryAfterMs(header: string | null, nowMs = Date.now()): number {
  if (!header) return 30 * 60 * 1000;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(24 * 60 * 60 * 1000, Math.max(60_000, seconds * 1000));
  const date = Date.parse(header);
  if (Number.isFinite(date) && date > nowMs) return Math.min(24 * 60 * 60 * 1000, date - nowMs);
  return 30 * 60 * 1000;
}
