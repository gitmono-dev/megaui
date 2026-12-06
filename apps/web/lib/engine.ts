// megaui-only (WA-04): process-wide engine domain singletons over `@megaui/database`.
//
// Diff vs upstream (GC-03):
// - upstream inlined `@libs/mega/services` module state; megaui wires
//   `createDocsDomain` / `createIssuesDomain` / `createClsDomain` once per
//   process via `getDb()` (ADR-ARCH-02 single PG dialect).

import { getDb, type Database } from "@megaui/database";
import {
  createAgentDomain,
  createBot,
  createChatDomain,
  createClsDomain,
  createCollabDomain,
  createDocsDomain,
  createIssuesDomain,
  createNotificationsDomain,
  createReleasesDomain,
  createSiteSettingsDomain,
  deactivateBot,
  getBot,
  hasGrantResourceAccess,
  issueBotGrant,
  issueBotToken,
  listBots,
  listBotTokens,
  listUserBotGrants,
  reactivateBot,
  registerGrantResource,
  revokeBotGrant,
  revokeBotToken,
  updateBot,
  verifyBotGrant,
  verifyBotToken,
  type AgentDomain,
  type ChatDomain,
  type ClsDomain,
  type CollabDomain,
  type CreateBotInput,
  type DocsDomain,
  type DrizzleTx,
  type IssueBotGrantInput,
  type IssueBotTokenInput,
  type IssuesDomain,
  type NotificationsDomain,
  type RegisterGrantResourceInput,
  type ReleasesDomain,
  type SiteSettingsDomain,
  type UpdateBotInput,
} from "@megaui/engine";

let docsDomain: DocsDomain | null = null;
let issuesDomain: IssuesDomain | null = null;
let clsDomain: ClsDomain | null = null;
let chatDomain: ChatDomain | null = null;
let releasesDomain: ReleasesDomain | null = null;
let notificationsDomain: NotificationsDomain | null = null;
let collabDomain: CollabDomain | null = null;
let agentDomain: AgentDomain | null = null;
let siteSettingsDomain: SiteSettingsDomain | null = null;

export function getDocsDomain(): DocsDomain {
  if (!docsDomain) {
    docsDomain = createDocsDomain(getDb());
  }
  return docsDomain;
}

export function getIssuesDomain(): IssuesDomain {
  if (!issuesDomain) {
    issuesDomain = createIssuesDomain(getDb());
  }
  return issuesDomain;
}

export function getClsDomain(): ClsDomain {
  if (!clsDomain) {
    clsDomain = createClsDomain(getDb());
  }
  return clsDomain;
}

export function getChatDomain(): ChatDomain {
  if (!chatDomain) {
    chatDomain = createChatDomain(getDb());
  }
  return chatDomain;
}

export function getReleasesDomain(): ReleasesDomain {
  if (!releasesDomain) {
    releasesDomain = createReleasesDomain(getDb());
  }
  return releasesDomain;
}

export function getNotificationsDomain(): NotificationsDomain {
  if (!notificationsDomain) {
    notificationsDomain = createNotificationsDomain(getDb());
  }
  return notificationsDomain;
}

export function getCollabDomain(): CollabDomain {
  if (!collabDomain) {
    collabDomain = createCollabDomain(getDb());
  }
  return collabDomain;
}

export function getAgentDomain(): AgentDomain {
  if (!agentDomain) {
    agentDomain = createAgentDomain(getDb());
  }
  return agentDomain;
}

export function getSiteSettingsDomain(): SiteSettingsDomain {
  if (!siteSettingsDomain) {
    siteSettingsDomain = createSiteSettingsDomain(getDb());
  }
  return siteSettingsDomain;
}

export interface BotsDomain {
  readonly db: Database;
  createBot(input: CreateBotInput, actorUserId: string): ReturnType<typeof createBot>;
  getBot(botId: string): ReturnType<typeof getBot>;
  listBots(): ReturnType<typeof listBots>;
  updateBot(botId: string, input: UpdateBotInput): ReturnType<typeof updateBot>;
  deactivateBot(botId: string): ReturnType<typeof deactivateBot>;
  reactivateBot(botId: string): ReturnType<typeof reactivateBot>;
  issueBotToken(
    botId: string,
    input: IssueBotTokenInput,
    actorUserId: string,
  ): ReturnType<typeof issueBotToken>;
  revokeBotToken(botId: string, tokenId: string): ReturnType<typeof revokeBotToken>;
  listBotTokens(botId: string): ReturnType<typeof listBotTokens>;
  verifyBotToken(plaintextToken: string): ReturnType<typeof verifyBotToken>;
  issueBotGrant(
    input: IssueBotGrantInput,
    actorUserId: string,
  ): ReturnType<typeof issueBotGrant>;
  listUserBotGrants(actorUserId: string): ReturnType<typeof listUserBotGrants>;
  revokeBotGrant(grantId: string, actorUserId: string): ReturnType<typeof revokeBotGrant>;
  verifyBotGrant(
    plaintextGrant: string,
    expectedBotId?: string,
  ): ReturnType<typeof verifyBotGrant>;
  registerGrantResource(
    tx: DrizzleTx,
    input: RegisterGrantResourceInput,
  ): ReturnType<typeof registerGrantResource>;
  hasGrantResourceAccess(
    grantId: string,
    resourceType: "doc" | "channel",
    resourceId: string,
  ): ReturnType<typeof hasGrantResourceAccess>;
}

let botsDomain: BotsDomain | null = null;

export function getBotsDomain(): BotsDomain {
  if (!botsDomain) {
    const db = getDb();
    botsDomain = {
      db,
      createBot: (input, actorUserId) => createBot(db, input, actorUserId),
      getBot: (botId) => getBot(db, botId),
      listBots: () => listBots(db),
      updateBot: (botId, input) => updateBot(db, botId, input),
      deactivateBot: (botId) => deactivateBot(db, botId),
      reactivateBot: (botId) => reactivateBot(db, botId),
      issueBotToken: (botId, input, actorUserId) =>
        issueBotToken(db, botId, input, actorUserId),
      revokeBotToken: (botId, tokenId) => revokeBotToken(db, botId, tokenId),
      listBotTokens: (botId) => listBotTokens(db, botId),
      verifyBotToken: (plaintextToken) => verifyBotToken(db, plaintextToken),
      issueBotGrant: (input, actorUserId) => issueBotGrant(db, input, actorUserId),
      listUserBotGrants: (actorUserId) => listUserBotGrants(db, actorUserId),
      revokeBotGrant: (grantId, actorUserId) => revokeBotGrant(db, grantId, actorUserId),
      verifyBotGrant: (plaintextGrant, expectedBotId) =>
        verifyBotGrant(db, plaintextGrant, expectedBotId),
      registerGrantResource: (tx, input) => registerGrantResource(tx, input),
      hasGrantResourceAccess: (grantId, resourceType, resourceId) =>
        hasGrantResourceAccess(db, grantId, resourceType, resourceId),
    };
  }
  return botsDomain;
}

/** Test-only reset — clears lazy singletons between contract cases. */
export function resetEngineDomainsForTests(): void {
  docsDomain = null;
  issuesDomain = null;
  clsDomain = null;
  chatDomain = null;
  releasesDomain = null;
  notificationsDomain = null;
  collabDomain = null;
  agentDomain = null;
  siteSettingsDomain = null;
  botsDomain = null;
}
