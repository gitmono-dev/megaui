// FSL-156: the Mega2 principal of a Feishu user. Kept in a module with no imports so that
// code on the sign-in path (`system-admin/login-proof.ts`, which `auth.ts` imports) can
// use it without importing `mega2-session.ts` (which imports `auth.ts`) and closing a cycle.
// `mega2-session.ts` re-exports it; it stays the single definition (GC-02).

/** FSL-156: the Mega2 principal of a Feishu user, `fs_<Better Auth user ID>`. */
export function feishuMega2Principal(userId: string): string {
  return `fs_${userId}`;
}
