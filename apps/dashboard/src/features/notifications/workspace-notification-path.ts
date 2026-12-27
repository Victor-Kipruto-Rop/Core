/** Only navigate to canonical internal destinations in the current workspace. */
export function workspaceNotificationPath(
  slug: string,
  path?: string | null,
): string | null {
  const prefix = `/w/${encodeURIComponent(slug)}/`;
  if (!path?.startsWith(prefix)) return null;
  const pathname = path.split(/[?#]/, 1)[0];
  try {
    for (const segment of pathname.split("/")) {
      const decoded = decodeURIComponent(segment);
      if (
        decoded === "." ||
        decoded === ".." ||
        /[\\/%]/.test(decoded) ||
        [...decoded].some((char) => char.charCodeAt(0) < 32)
      )
        return null;
    }
    const origin = "https://core.invalid";
    const parsed = new URL(path, origin);
    if (
      parsed.origin !== origin ||
      !parsed.pathname.startsWith(prefix) ||
      parsed.pathname === prefix
    )
      return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}
