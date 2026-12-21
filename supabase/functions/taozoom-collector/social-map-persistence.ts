export async function persistSocialMapIndependently<T>(
  rows: T[],
  write: (rows: T[]) => Promise<unknown>,
): Promise<string | null> {
  if (!rows.length) return null;
  try {
    await write(rows);
    return null;
  } catch (error) {
    return String(error).slice(0, 180);
  }
}
