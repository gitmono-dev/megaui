import { registerMegaRoute } from "../dispatch";
import { only } from "./shared";
import { readSystemAdminMe } from "@/lib/system-admin/gate";

registerMegaRoute({
  match: (method, segments) => method === "GET" && only(segments, ["system-admin", "me"]),
  handle: async (context) => readSystemAdminMe(context.headers),
});
