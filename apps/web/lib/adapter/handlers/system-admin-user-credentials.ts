// megaui-only: per-user Mega2 credential administration for system code admins
// (`/workspace/admin/users` → "Manage Git credentials").
//
//   GET    system-admin/users/{userId}/credentials
//   DELETE system-admin/users/{userId}/tokens/{tokenId}
//   DELETE system-admin/users/{userId}/ssh/{keyId}
//   POST   system-admin/users/{userId}/credentials/revoke-all
import { registerMegaRoute } from "../dispatch";
import {
  listUserMega2CredentialsForAdmin,
  revokeAllUserMega2CredentialsForAdmin,
  revokeUserMega2SshKeyForAdmin,
  revokeUserMega2TokenForAdmin,
} from "../../system-admin/mega2-user-credentials";

function userSegments(segments: readonly string[], length: number): boolean {
  return segments.length === length && segments[0] === "system-admin" && segments[1] === "users"
    && (segments[2] ?? "") !== "";
}

registerMegaRoute({
  match: (method, segments) => method === "GET" && userSegments(segments, 4) && segments[3] === "credentials",
  handle: async (context) => listUserMega2CredentialsForAdmin(context.headers, context.segments[2]!),
});

registerMegaRoute({
  match: (method, segments) => method === "DELETE" && userSegments(segments, 5) && segments[3] === "tokens",
  handle: async (context) => revokeUserMega2TokenForAdmin(context.headers, context.segments[2]!, context.segments[4] ?? ""),
});

registerMegaRoute({
  match: (method, segments) => method === "DELETE" && userSegments(segments, 5) && segments[3] === "ssh",
  handle: async (context) => revokeUserMega2SshKeyForAdmin(context.headers, context.segments[2]!, context.segments[4] ?? ""),
});

registerMegaRoute({
  match: (method, segments) => method === "POST" && userSegments(segments, 5)
    && segments[3] === "credentials" && segments[4] === "revoke-all",
  handle: async (context) => revokeAllUserMega2CredentialsForAdmin(context.headers, context.segments[2]!),
});
