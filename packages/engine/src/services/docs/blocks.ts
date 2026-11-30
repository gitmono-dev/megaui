// megaui:libs/mega/services/blocks.ts@0ff3a9d
//
// Diff vs upstream (GC-03, registered on the EG-03 task card):
// - No `MEGA_DOCS_DATA_BACKEND=mock` branch / blocks-mock store (DEBT-04).
// - No FTS sync (`search-fts.ts` / `syncBlocksFtsForSource`) — the PG-FTS
//   search surface is EG-10 (ADR-FS-01), not this card.
// - No `filterBlockSearchByAcl` / `searchBlocks` — block search is EG-10;
//   this card only rebuilds/lists the flattened block index for backlinks
//   and embed-subtree resolution.
// - Single PG dialect (ADR-ARCH-02): no sqlite/d1 transaction branch.
// - Explicit `Database` injection; no process-wide repo singleton / test seam.
import { and, eq, sql } from "drizzle-orm";
import {
  megaContentBlocks,
  megaContentBlockVariants,
  megaContentContainerTypes,
  type Database,
  type MegaContentBlockVariant,
} from "@megaui/database";

const TEXT_SUMMARY_MAX = 120;

export type ExtractedContentBlock = {
  blockId: string;
  parentBlockId: string | null;
  depth: number;
  variant: MegaContentBlockVariant;
  textSummary: string;
  /** Ancestor summaries (outer → inner) for search path display. */
  pathParts: string[];
};

type LexicalWalkNode = {
  type?: string;
  text?: string;
  blockId?: string;
  variant?: string;
  listKind?: string;
  children?: LexicalWalkNode[];
};

function collectPlainText(node: LexicalWalkNode): string {
  if (typeof node.text === "string") return node.text;
  return (node.children ?? []).map(collectPlainText).join("");
}

function truncateSummary(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, TEXT_SUMMARY_MAX);
}

function mapVariant(node: LexicalWalkNode): MegaContentBlockVariant {
  if (node.type === "mega-code-block") return megaContentBlockVariants.CODE;
  if (node.children?.some(child => child.type === "mega-roam-macro" && /^\{\{\[\[(?:TODO|DONE)\]\]\}\}$/.test(child.text ?? ""))) return megaContentBlockVariants.TODO;
  if (node.listKind === "bullet") return megaContentBlockVariants.BULLET;
  if (node.listKind === "ordered") return megaContentBlockVariants.NUMBERED;
  switch (node.variant) {
    case "h1":
    case "h2":
    case "h3":
      return megaContentBlockVariants.HEADING;
    case "quote":
      return megaContentBlockVariants.QUOTE;
    case "todo":
      return megaContentBlockVariants.TODO;
    case "text":
      return megaContentBlockVariants.PARAGRAPH;
    default:
      return megaContentBlockVariants.PARAGRAPH;
  }
}

function isIndexableContainer(node: LexicalWalkNode): boolean {
  return Boolean(
    node.blockId &&
      (node.type === "mega-block" ||
        node.type === "mega-code-block" ||
        node.type === "mega-table-block" ||
        node.type === "mega-outline-table" ||
        node.type === "mega-hr-block"),
  );
}

/**
 * Headless walk of Lexical EditorState JSON collecting all nested mega-blocks
 * (depth ≥ 0) including leaf code/table/hr containers.
 */
export function extractBlocksFromEditorState(editorStateJSON: string): ExtractedContentBlock[] {
  let root: LexicalWalkNode;
  try {
    const parsed = JSON.parse(editorStateJSON) as { root?: LexicalWalkNode };
    root = parsed.root ?? {};
  } catch {
    return [];
  }

  const out: ExtractedContentBlock[] = [];

  const walk = (
    node: LexicalWalkNode,
    depth: number,
    parentBlockId: string | null,
    pathParts: string[],
  ): void => {
    if (isIndexableContainer(node) && node.blockId) {
      const textSummary = truncateSummary(collectPlainText(node));
      const nextPath = textSummary ? [...pathParts, textSummary] : pathParts;
      out.push({
        blockId: node.blockId,
        parentBlockId,
        depth,
        variant: mapVariant(node),
        textSummary,
        pathParts: pathParts.slice(),
      });
      for (const child of node.children ?? []) {
        walk(child, depth + 1, node.blockId, nextPath);
      }
      return;
    }

    for (const child of node.children ?? []) {
      walk(child, depth, parentBlockId, pathParts);
    }
  };

  walk(root, 0, null, []);

  return out
    .slice()
    .sort((left, right) => left.depth - right.depth || left.blockId.localeCompare(right.blockId));
}

function stableBlockRowId(sourceType: string, sourceId: string, blockId: string): string {
  return `blk_idx_${sourceType}_${sourceId}_${blockId}`;
}

export interface BlockIndexRow {
  blockId: string;
  parentBlockId: string | null;
  depth: number;
  variant: string;
  textSummary: string | null;
}

export interface BlocksRepo {
  rebuildForSource(
    sourceType: string,
    sourceId: string,
    bodyJson: string,
  ): Promise<ExtractedContentBlock[]>;
  deleteForSource(sourceType: string, sourceId: string): Promise<void>;
  listBySource(sourceType: string, sourceId: string): Promise<BlockIndexRow[]>;
}

/**
 * Delete+insert block index rows for one source on an already-open transaction.
 * Used by `createBlocksRepo.rebuildForSource` and by docs' serialized
 * derived-index rebuild (advisory-locked with links in one tx).
 */
export async function replaceBlocksForSourceOnTx(
  tx: Database,
  sourceType: string,
  sourceId: string,
  bodyJson: string,
): Promise<ExtractedContentBlock[]> {
  const extracted = extractBlocksFromEditorState(bodyJson);
  await tx
    .delete(megaContentBlocks)
    .where(and(eq(megaContentBlocks.sourceType, sourceType), eq(megaContentBlocks.sourceId, sourceId)));

  if (extracted.length > 0) {
    const now = new Date();
    await tx.insert(megaContentBlocks).values(
      extracted.map((row) => ({
        id: stableBlockRowId(sourceType, sourceId, row.blockId),
        sourceType,
        sourceId,
        blockId: row.blockId,
        parentBlockId: row.parentBlockId,
        depth: row.depth,
        variant: row.variant,
        textSummary: row.textSummary || null,
        createdAt: now,
        updatedAt: now,
      })),
    );
  }
  return extracted;
}

/**
 * GC-08: block rebuild is a delete+insert full replace keyed by
 * (sourceType, sourceId), run in its own transaction after the owning
 * content write commits (see `docs.ts` `afterDocBodyWrite`).
 */
export function createBlocksRepo(database: Database): BlocksRepo {
  return {
    async rebuildForSource(sourceType, sourceId, bodyJson) {
      return database.transaction(async (tx) => replaceBlocksForSourceOnTx(tx, sourceType, sourceId, bodyJson));
    },

    async deleteForSource(sourceType, sourceId) {
      await database
        .delete(megaContentBlocks)
        .where(
          and(eq(megaContentBlocks.sourceType, sourceType), eq(megaContentBlocks.sourceId, sourceId)),
        );
    },

    async listBySource(sourceType, sourceId) {
      return database
        .select({
          blockId: megaContentBlocks.blockId,
          parentBlockId: megaContentBlocks.parentBlockId,
          depth: megaContentBlocks.depth,
          variant: megaContentBlocks.variant,
          textSummary: megaContentBlocks.textSummary,
        })
        .from(megaContentBlocks)
        .where(
          and(eq(megaContentBlocks.sourceType, sourceType), eq(megaContentBlocks.sourceId, sourceId)),
        );
    },
  };
}

export async function rebuildDocBlocks(
  repo: BlocksRepo,
  docId: string,
  bodyJson: string,
): Promise<ExtractedContentBlock[]> {
  return repo.rebuildForSource(megaContentContainerTypes.DOC, docId, bodyJson);
}

export async function deleteBlocksForDoc(repo: BlocksRepo, docId: string): Promise<void> {
  await repo.deleteForSource(megaContentContainerTypes.DOC, docId);
}

/** List indexed blocks for a doc (CE-51 backlinks block-context join). */
export async function listBlocksForDoc(repo: BlocksRepo, docId: string): Promise<BlockIndexRow[]> {
  return repo.listBySource(megaContentContainerTypes.DOC, docId);
}

const MAX_ANCESTOR_PATH_KEYS = 200;
const MAX_ANCESTOR_HOPS = 64;

export interface BlockAncestorPathKey {
  sourceType: string;
  sourceId: string;
  blockId: string;
}

type AncestorWalkRow = {
  key_idx: number;
  hops: number;
  parent_block_id: string | null;
  text_summary: string | null;
};

/**
 * Package-internal batch lookup of ancestor text summaries (outer -> inner)
 * for up to 200 composite `(sourceType, sourceId, blockId)` keys in a single
 * recursive CTE query (no explicit transaction, max 64 ancestor hops).
 *
 * Returns `null` for any key that is missing, has a broken/cyclic parent chain
 * within its `(sourceType, sourceId)`, or exceeds 64 ancestor hops.
 */
export async function listBlockAncestorPaths(
  database: Database,
  keys: readonly BlockAncestorPathKey[],
): Promise<(string[] | null)[]> {
  if (keys.length > MAX_ANCESTOR_PATH_KEYS) {
    throw new RangeError(
      `listBlockAncestorPaths accepts at most ${MAX_ANCESTOR_PATH_KEYS} keys per call (received ${keys.length})`,
    );
  }
  if (keys.length === 0) return [];

  const valuesList = sql.join(
    keys.map(
      (key, index) =>
        sql`(${index}::int, ${key.sourceType}::text, ${key.sourceId}::text, ${key.blockId}::text)`,
    ),
    sql`, `,
  );

  const result = await database.execute<AncestorWalkRow>(sql`
    WITH RECURSIVE req(key_idx, source_type, source_id, block_id) AS (
      VALUES ${valuesList}
    ),
    walk(key_idx, source_type, source_id, current_block_id, parent_block_id, text_summary, hops, visited) AS (
      SELECT
        r.key_idx,
        b.source_type,
        b.source_id,
        b.block_id,
        b.parent_block_id,
        b.text_summary,
        0,
        ARRAY[b.block_id]
      FROM req r
      INNER JOIN mega_content_blocks b
        ON b.source_type = r.source_type
       AND b.source_id = r.source_id
       AND b.block_id = r.block_id

      UNION ALL

      SELECT
        w.key_idx,
        w.source_type,
        w.source_id,
        p.block_id,
        p.parent_block_id,
        p.text_summary,
        w.hops + 1,
        w.visited || p.block_id
      FROM walk w
      INNER JOIN mega_content_blocks p
        ON p.source_type = w.source_type
       AND p.source_id = w.source_id
       AND p.block_id = w.parent_block_id
      WHERE w.parent_block_id IS NOT NULL
        AND w.hops < ${MAX_ANCESTOR_HOPS}
        AND NOT (p.block_id = ANY(w.visited))
    )
    SELECT key_idx, hops, parent_block_id, text_summary
    FROM walk
    ORDER BY key_idx, hops
  `);

  const chainsByKey = new Map<number, AncestorWalkRow[]>();
  for (const row of result.rows) {
    const keyIdx = Number(row.key_idx);
    const list = chainsByKey.get(keyIdx);
    if (list) list.push(row);
    else chainsByKey.set(keyIdx, [row]);
  }

  return keys.map((_, index) => {
    const chain = chainsByKey.get(index);
    if (!chain || chain.length === 0) return null;
    const top = chain[chain.length - 1]!;
    if (top.parent_block_id !== null) return null;
    const path: string[] = [];
    for (let i = chain.length - 1; i >= 1; i -= 1) {
      const summary = chain[i]!.text_summary;
      if (summary && summary.length > 0) {
        path.push(summary);
      }
    }
    return path;
  });
}
