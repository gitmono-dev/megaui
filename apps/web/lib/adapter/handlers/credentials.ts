// megaui:apps/next-app/lib/mega-api.ts@0ff3a9d (user credentials segments)

import { z } from "zod";

import {
  addSshKey,
  addGpgKey,
  deleteGpgKey,
  listGpgKeys,
  deletePersonalAccessToken,
  deleteSshKey,
  generatePersonalAccessToken,
  listPersonalAccessTokens,
  listSshKeys,
} from "../mega2/user-credentials";
import type { PersonalAccessTokenExpiryDays } from "../mega2/types";
import { registerMegaRoute, type MegaDispatchContext } from "../dispatch";
import { invalidRoute, only, segmentNumber } from "./shared";

const addSshKeySchema = z.object({
  title: z.string().trim().min(1),
  publicKey: z.string().trim().min(1),
});
/** `{}` keeps Mega2's default expiry; `expiresInDays` is one of `PERSONAL_ACCESS_TOKEN_EXPIRY_DAYS`. */
const generateTokenSchema = z.object({
  expiresInDays: z.union([z.literal(30), z.literal(90), z.literal(365)]).optional(),
}).strict() satisfies z.ZodType<{ expiresInDays?: PersonalAccessTokenExpiryDays }>;
const addGpgKeySchema = z.object({
  publicKey: z.string().trim().max(100_000)
    .startsWith("-----BEGIN PGP PUBLIC KEY BLOCK-----")
    .refine(value => !value.includes("-----BEGIN PGP PRIVATE KEY BLOCK-----")),
});

async function dispatchCredentialsGet(context: MegaDispatchContext): Promise<unknown> {
  const { segments, headers } = context;

  if (only(segments, ["user", "ssh"])) {
    return listSshKeys(headers);
  }
  if (only(segments, ["user", "gpg"])) return listGpgKeys(headers);
  if (only(segments, ["user", "tokens"])) {
    return listPersonalAccessTokens(headers);
  }

  return invalidRoute(segments);
}

async function dispatchCredentialsPost(context: MegaDispatchContext): Promise<unknown> {
  const { segments, body, headers } = context;

  if (only(segments, ["user", "ssh"])) {
    return addSshKey(addSshKeySchema.parse(body), headers);
  }
  if (only(segments, ["user", "gpg"])) {
    return addGpgKey(addGpgKeySchema.parse(body).publicKey, headers);
  }
  if (only(segments, ["user", "tokens", "generate"])) {
    const { expiresInDays } = generateTokenSchema.parse(body ?? {});
    return generatePersonalAccessToken(headers, expiresInDays === undefined ? {} : { expiresInDays });
  }

  return invalidRoute(segments);
}

async function dispatchCredentialsDelete(context: MegaDispatchContext): Promise<unknown> {
  const { segments, headers } = context;

  if (segments[0] === "user" && segments[1] === "ssh" && segments.length === 3) {
    return deleteSshKey(segmentNumber(segments[2]), headers);
  }
  if (segments[0] === "user" && segments[1] === "gpg" && segments.length === 3) {
    return deleteGpgKey(z.string().min(1).max(128).parse(segments[2]), headers);
  }
  if (segments[0] === "user" && segments[1] === "tokens" && segments.length === 3) {
    return deletePersonalAccessToken(segmentNumber(segments[2]), headers);
  }

  return invalidRoute(segments);
}

function matchesCredentialsRoutes(segments: readonly string[]): boolean {
  return segments[0] === "user" && (segments[1] === "ssh" || segments[1] === "gpg" || segments[1] === "tokens");
}

registerMegaRoute({
  match: (_method, segments) => matchesCredentialsRoutes(segments),
  handle: async (context) => {
    switch (context.method) {
      case "GET":
        return dispatchCredentialsGet(context);
      case "POST":
        return dispatchCredentialsPost(context);
      case "DELETE":
        return dispatchCredentialsDelete(context);
      default:
        return invalidRoute(context.segments);
    }
  },
});
