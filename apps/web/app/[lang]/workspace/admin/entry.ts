export function showSystemAdminEntry(me: {
  readonly systemAdmin?: boolean;
  readonly mega2CodeAdminStatus?: "unavailable";
} | undefined): boolean {
  return me?.systemAdmin === true;
}
