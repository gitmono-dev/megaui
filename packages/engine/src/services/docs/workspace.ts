// megaui-only (Doc block history, reactions, whiteboards and personal Desk)
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import {
  megaContent,
  megaDocs,
  megaContentContainerTypes,
  megaBlockHistory as history,
  megaBlockReactions as reactions,
  megaBlockBoards as boards,
  megaDocDesk as desk,
  type Database,
} from "@megaui/database";
import { MegaConflictError, MegaNotFoundError, MegaUnauthorizedError } from "../../errors";
import type { AclService } from "../acl";
import { resolvePublicProfiles } from "../public-profile";
import { isRootBlockType } from "./body-format";

type Node = {
  todoChecked?: boolean;
  variant?: string;
  type?: string;
  blockId?: string;
  text?: string;
  children?: Node[];
};
function blocks(body: unknown) {
  const result = new Map<string, Node>();
  function visit(node: Node) {
    const kids = node.children ?? [];
    if (node.blockId && isRootBlockType(node.type)) {
      // Descendants have their own histories. Restoring a parent never rolls them back.
      const snapshot = { ...node };
      if (snapshot.variant !== "todo" && !snapshot.todoChecked) delete snapshot.todoChecked;
      if (node.children) snapshot.children = kids.filter((child) => !isRootBlockType(child.type));
      result.set(node.blockId, snapshot);
    }
    kids.forEach(visit);
  }
  const root = (body as { root?: Node } | undefined)?.root;
  if (root) visit(root);
  return result;
}
async function current(db: Database, docId: string) {
  const [row] = await db
    .select({ body: megaContent.bodyJson })
    .from(megaContent)
    .innerJoin(megaDocs, eq(megaDocs.id, megaContent.containerId))
    .where(
      and(
        isNull(megaDocs.deletedAt),
        eq(megaContent.containerType, megaContentContainerTypes.DOC),
        eq(megaContent.containerId, docId),
      ),
    );
  return blocks(row?.body);
}
export async function recordBlocks(
  tx: Database,
  docId: string,
  body: unknown,
  revision: number,
  authorId: string | null | undefined,
  editedBlocks?: string[],
) {
  const previous = revision === 1 ? new Map<string, Node>() : await current(tx, docId);
  const rows: (typeof history.$inferInsert)[] = [];
  const touched = new Set(editedBlocks);
  const changes = [...blocks(body)].filter(
    ([id, node]) => touched.has(id) || !isDeepStrictEqual(node, previous.get(id)),
  );
  if (!changes.length) return;
  // A peer can persist the merged document before our own debounced save arrives.
  // Compare locally authored blocks to their last attributed state, not just the body.
  const known =
    revision === 1
      ? []
      : await tx
          .selectDistinctOn([history.blockId], { id: history.blockId, snapshot: history.snapshot })
          .from(history)
          .where(
            and(
              eq(history.docId, docId),
              inArray(
                history.blockId,
                changes.map(([id]) => id),
              ),
            ),
          )
          .orderBy(history.blockId, desc(history.revision));
  const latest = new Map(known.map((v) => [v.id, v.snapshot]));
  for (const [blockId, snapshot] of changes) {
    const old = previous.get(blockId);
    if (isDeepStrictEqual(latest.get(blockId), snapshot)) continue;
    if (!latest.has(blockId) && old) {
      if (isDeepStrictEqual(old, snapshot)) continue;
      rows.push({ id: randomUUID(), docId, blockId, revision: 0, snapshot: old });
    }
    if (editedBlocks && !touched.has(blockId)) continue;
    rows.push({ id: randomUUID(), docId, blockId, revision, authorId, snapshot });
  }
  for (let offset = 0; offset < rows.length; offset += 500)
    await tx.insert(history).values(rows.slice(offset, offset + 500));
}
type Actor = string | null | undefined;
function signed(actor: Actor) {
  if (!actor) throw new MegaUnauthorizedError("Sign in required");
  return actor;
}
export function docWorkspace(db: Database, acl: AclService) {
  async function check(docId: string, blockId: string, actor: Actor, write = false) {
    await acl.assert(docId, actor, write ? "write" : "read");
    if (!(await current(db, docId)).has(blockId)) throw new MegaNotFoundError("Block", blockId);
  }
  async function activity(docId: string, blockId: string, actor: Actor) {
    await check(docId, blockId, actor);
    const versions = await db
      .select()
      .from(history)
      .where(and(eq(history.docId, docId), eq(history.blockId, blockId)))
      .orderBy(desc(history.revision));
    const votes = await db
      .select()
      .from(reactions)
      .where(and(eq(reactions.docId, docId), eq(reactions.blockId, blockId)));
    const profiles = await resolvePublicProfiles(db, [
      ...versions.map((v) => v.authorId ?? ""),
      ...votes.map((v) => v.userId),
    ]);
    return {
      versions: versions.map((v) => ({
        ...v,
        author: v.authorId ? profiles.get(v.authorId)?.displayName : null,
      })),
      reactions: votes.map((v) => ({
        emoji: v.emoji,
        mine: v.userId === actor,
        name: profiles.get(v.userId)?.displayName,
      })),
    };
  }
  return {
    activity,
    async react(docId: string, blockId: string, actor: Actor, emoji: string, active: boolean) {
      const userId = signed(actor);
      await check(docId, blockId, userId, true);
      if (active)
        await db.insert(reactions).values({ docId, blockId, userId, emoji }).onConflictDoNothing();
      else
        await db
          .delete(reactions)
          .where(
            and(
              eq(reactions.docId, docId),
              eq(reactions.blockId, blockId),
              eq(reactions.userId, userId),
              eq(reactions.emoji, emoji),
            ),
          );
      return activity(docId, blockId, userId);
    },
    async board(
      docId: string,
      blockId: string,
      actor: Actor,
      input?: { scene: unknown[]; revision: number },
    ) {
      if (blockId === "document") {
        await acl.assert(docId, actor, input ? "write" : "read");
        const [doc] = await db.select({id: megaDocs.id}).from(megaDocs)
          .where(and(eq(megaDocs.id, docId), isNull(megaDocs.deletedAt)));
        if (!doc) throw new MegaNotFoundError("Document", docId);
      } else {
        await check(docId, blockId, actor, !!input);
      }
      const where = and(eq(boards.docId, docId), eq(boards.blockId, blockId));
      if (!input)
        return (await db.select().from(boards).where(where))[0] ?? { revision: 0, scene: [] };
      const { scene, revision } = input;
      const [row] =
        revision === 0
          ? await db
              .insert(boards)
              .values({ docId, blockId, scene, revision: 1 })
              .onConflictDoNothing()
              .returning()
          : await db
              .update(boards)
              .set({ scene, revision: revision + 1 })
              .where(and(where, eq(boards.revision, revision)))
              .returning();
      if (!row) throw new MegaConflictError("Whiteboard has changed");
      return row;
    },
    async desk(actor: Actor) {
      return db
        .select({ key: desk.key, value: desk.value })
        .from(desk)
        .where(eq(desk.userId, signed(actor)))
        .orderBy(desc(desk.updatedAt));
    },
    async setDesk(actor: Actor, key: string, value: unknown) {
      const userId = signed(actor);
      if (value === null)
        await db.delete(desk).where(and(eq(desk.userId, userId), eq(desk.key, key)));
      else
        await db
          .insert(desk)
          .values({ userId, key, value })
          .onConflictDoUpdate({
            target: [desk.userId, desk.key],
            set: { value, updatedAt: new Date() },
          });
      return { saved: true };
    },
  };
}
