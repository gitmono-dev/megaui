export const DEFAULT_SITE_NAME = "Mega";

/**
 * The configured MegaUI project/site display name.
 * Reads runtime `MEGA_SITE_NAME` (falling back to `MEGA_WORKSPACE_NAME` and
 * legacy `NEXT_PUBLIC_MEGA_SITE_NAME`) so prebuilt Docker images reflect
 * runtime configuration without rebuilding.
 */
export function getSiteName(): string {
  const configured =
    process.env.MEGA_SITE_NAME?.trim() ||
    process.env.MEGA_WORKSPACE_NAME?.trim() ||
    process.env.NEXT_PUBLIC_MEGA_SITE_NAME?.trim();
  return configured || DEFAULT_SITE_NAME;
}

/** Replaces the default brand in dictionary copy with the configured site name. */
export function applySiteName(text: string, siteName: string = getSiteName()): string {
  const name = siteName.trim() || DEFAULT_SITE_NAME;
  if (name === DEFAULT_SITE_NAME) return text;
  return text.replaceAll(DEFAULT_SITE_NAME, name);
}
