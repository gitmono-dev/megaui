import { registerMegaRoute } from "../dispatch";
import { only } from "./shared";
import { readCodeAdmins } from "../mega2/code-gate";

registerMegaRoute({
  match: (method, segments) => method === "GET" && only(segments, ["system-admin", "code-admins"]),
  handle: async (context) => readCodeAdmins(context.headers),
});
