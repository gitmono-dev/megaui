// megaui-only (universal @mention resolution & notification helper)
import {
  extractLexicalMentionTargets,
  extractTextMentionHandles,
  isValidMegaLexicalJson,
  lexicalJsonToChatSegments,
  lexicalJsonToMarkdown,
  textToChatSegments,
} from "@megaui/content";
import type { ChatSegment, User } from "@megaui/core";
import { megaNotificationKinds, type Database, type MegaNotificationKind } from "@megaui/database";

import { MAX_CHAT_MESSAGE_SEGMENTS, MAX_CHAT_MESSAGE_TEXT_LENGTH } from "./chat/limits";
import type { NotificationsService } from "./notifications/notifications";
import { listAllPublicProfiles } from "./public-profile";

export interface ResolveMentionsInput {
  body?: string | null;
  bodyJson?: string | null;
  excludeUserId?: string | null;
}

export interface DiffMentionsInput {
  previousBody?: string | null;
  previousBodyJson?: string | null;
  nextBody?: string | null;
  nextBodyJson?: string | null;
  excludeUserId?: string | null;
}

export interface NotifyMentionedUsersInput {
  recipients: readonly User[];
  kind?: MegaNotificationKind;
  entityType: string;
  entityId: string;
  url: string;
  summary: string;
  idempotencyScope: string;
}

/** Converts `body` / `bodyJson` or explicit segments into bounded `ChatSegment[]`. */
export function resolveChatMessageSegments(input: {
  body?: string | null;
  bodyJson?: string | null;
  segments?: readonly ChatSegment[];
}): ChatSegment[] {
  if (input.segments && input.segments.length > 0) {
    return [...input.segments];
  }
  const rawSegments = isValidMegaLexicalJson(input.bodyJson)
    ? lexicalJsonToChatSegments(input.bodyJson)
    : textToChatSegments(input.body ?? "");

  const bounded: ChatSegment[] = [];
  for (const segment of rawSegments.slice(0, MAX_CHAT_MESSAGE_SEGMENTS)) {
    if (segment.type === "text" || segment.type === "code") {
      if (segment.text.length > MAX_CHAT_MESSAGE_TEXT_LENGTH) {
        bounded.push({ ...segment, text: segment.text.slice(0, MAX_CHAT_MESSAGE_TEXT_LENGTH) });
      } else if (segment.text.length > 0) {
        bounded.push(segment);
      }
      continue;
    }
    bounded.push(segment);
  }

  if (bounded.length > 0) return bounded;
  const fallbackText = (input.body ?? "").trim().slice(0, MAX_CHAT_MESSAGE_TEXT_LENGTH);
  return [{ type: "text", text: fallbackText || " " }];
}

/** Builds a clean single-line plain-text snippet for notification summaries. */
export function summarizeMentionSnippet(raw: string | null | undefined, maxLength = 80, format: (text: string) => string = (text) => text): string {
  const value = raw?.trim() ?? "";
  if (!value) return "";
  const plain = isValidMegaLexicalJson(value) ? lexicalJsonToMarkdown(value) : value;
  const normalized = format(plain).replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

/** Resolves all non-banned workspace users mentioned in `body` / `bodyJson`. */
export async function resolveMentionedUsers(
  database: Database,
  input: ResolveMentionsInput,
): Promise<User[]> {
  const hasJson = isValidMegaLexicalJson(input.bodyJson);
  const bodyText = input.body?.trim() ?? "";
  const bodyIsJson = bodyText.length > 0 && isValidMegaLexicalJson(bodyText);

  const targets = [
    ...(hasJson ? extractLexicalMentionTargets(input.bodyJson) : []),
    ...(bodyIsJson ? extractLexicalMentionTargets(bodyText) : []),
  ];
  const plainHandles = bodyText && !bodyIsJson ? extractTextMentionHandles(bodyText) : [];
  if (targets.length === 0 && plainHandles.length === 0) return [];

  const users = await listAllPublicProfiles(database);
  const byId = new Map<string, User>();
  const byHandle = new Map<string, User>();
  for (const member of users) {
    byId.set(member.id, member);
    byHandle.set(member.username.toLowerCase(), member);
    const displayKey = member.displayName.trim().toLowerCase();
    if (displayKey && !byHandle.has(displayKey)) {
      byHandle.set(displayKey, member);
    }
  }

  const excludedId = input.excludeUserId?.trim() || "";
  const matched = new Map<string, User>();
  const addMatch = (member: User | undefined) => {
    if (!member) return;
    if (excludedId && member.id === excludedId) return;
    matched.set(member.id, member);
  };

  for (const target of targets) {
    if (target.id && byId.has(target.id)) {
      addMatch(byId.get(target.id));
      continue;
    }
    const handleKey = target.handle.replace(/^@/, "").trim().toLowerCase();
    if (handleKey) addMatch(byHandle.get(handleKey));
  }

  for (const handle of plainHandles) {
    const handleKey = handle.replace(/^@/, "").trim().toLowerCase();
    if (handleKey) addMatch(byHandle.get(handleKey));
  }

  return Array.from(matched.values());
}

/** Returns users newly mentioned in `next` compared with `previous`. */
export async function diffNewMentionedUsers(
  database: Database,
  input: DiffMentionsInput,
): Promise<User[]> {
  const nextUsers = await resolveMentionedUsers(database, {
    body: input.nextBody,
    bodyJson: input.nextBodyJson,
    excludeUserId: input.excludeUserId,
  });
  if (nextUsers.length === 0) return [];

  const prevUsers = await resolveMentionedUsers(database, {
    body: input.previousBody,
    bodyJson: input.previousBodyJson,
    excludeUserId: input.excludeUserId,
  });
  const previousIds = new Set(prevUsers.map((member) => member.id));
  return nextUsers.filter((member) => !previousIds.has(member.id));
}

/** Idempotently notifies all recipients without failing the caller write if delivery fails. */
export async function notifyMentionedUsers(
  notifications: Pick<NotificationsService, "generateNotification">,
  input: NotifyMentionedUsersInput,
): Promise<void> {
  if (input.recipients.length === 0) return;
  const kind = input.kind ?? megaNotificationKinds.MENTION;
  await Promise.allSettled(
    input.recipients.map((recipient) =>
      notifications.generateNotification({
        userId: recipient.id,
        kind,
        entityType: input.entityType,
        entityId: input.entityId,
        url: input.url,
        summary: input.summary,
        idempotencyKey: `${input.idempotencyScope}:${recipient.id}`,
      }),
    ),
  );
}
