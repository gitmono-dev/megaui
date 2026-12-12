/**
 * megaui:libs/mega/title-index.ts@0ff3a9d
 *
 * Wikilink/entity title index used by `[[...]]` autocomplete and CE-42
 * linkify (`linkify-plain.ts`).
 *
 * Intentional diff vs upstream (GC-03): the upstream source built the index
 * directly from `libs/mega/fixtures/*` (a hard fixture-data coupling that
 * would make `core` a non-leaf package once fixtures move to `apps/web` /
 * `packages/engine`). This port takes the doc/issue/CL/user rows as plain
 * data (`TitleIndexSource`) so the index builder stays a pure function with
 * no dependency on any particular data source — callers (mock service,
 * future `GET /api/mega/docs/title-index` route) supply the rows.
 */

import type { CL, Doc, Issue, User } from './types'

export type TitleIndexEntry = {
  kind: 'doc' | 'issue' | 'cl' | 'user'
  targetTitle: string
  targetId: string
  detail?: string
  aliases?: readonly string[]
}

export type TitleIndexIssueInput = Pick<Issue, 'number' | 'title'> & {
  publicId?: string | null
}

export type TitleIndexCLInput = Pick<CL, 'publicId' | 'title'> & {
  number?: number
  link?: string | null
  legacyPublicId?: string | null
  underscorePublicId?: string | null
}

export interface TitleIndexSource {
  docs?: readonly Pick<Doc, 'id' | 'title'>[]
  issues?: readonly TitleIndexIssueInput[]
  cls?: readonly TitleIndexCLInput[]
  users?: readonly Pick<User, 'username' | 'displayName'>[]
}

function collectAliases(
  primaryId: string,
  candidates: readonly (string | null | undefined)[],
): string[] | undefined {
  const seen = new Set<string>([primaryId])
  const aliases: string[] = []
  for (const raw of candidates) {
    const value = raw?.trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    aliases.push(value)
  }
  return aliases.length > 0 ? aliases : undefined
}

/** Builds a title index from workspace rows (docs/issues/CLs/users). */
export function buildTitleIndex(source: TitleIndexSource): TitleIndexEntry[] {
  const docs = (source.docs ?? []).map((doc) => ({
    kind: 'doc' as const,
    targetTitle: doc.title,
    targetId: doc.id,
    detail: 'doc',
  }))
  const issues = (source.issues ?? []).map((issue) => {
    const targetId = String(issue.number)
    const aliases = collectAliases(targetId, [issue.publicId])
    return {
      kind: 'issue' as const,
      targetTitle: issue.title,
      targetId,
      detail: `#${issue.number}`,
      ...(aliases ? { aliases } : {}),
    }
  })
  const cls = (source.cls ?? []).map((cl) => {
    const numberText = cl.number !== undefined ? String(cl.number) : undefined
    const aliases = collectAliases(cl.publicId, [
      numberText,
      numberText ? `!${numberText}` : undefined,
      cl.link,
      cl.legacyPublicId,
      cl.underscorePublicId,
    ])
    return {
      kind: 'cl' as const,
      targetTitle: cl.title,
      targetId: cl.publicId,
      detail: cl.publicId,
      ...(aliases ? { aliases } : {}),
    }
  })
  const users = (source.users ?? []).map((user) => ({
    kind: 'user' as const,
    targetTitle: user.displayName,
    targetId: user.username,
    detail: `@${user.username}`,
  }))
  return [...docs, ...issues, ...cls, ...users]
}

export interface SearchableTitleEntry {
  readonly kind: string
  readonly targetTitle: string
  readonly targetId?: string
  readonly detail?: string
  readonly aliases?: readonly string[]
}

function entryMatchesNeedle(entry: SearchableTitleEntry, needle: string): boolean {
  return (
    entry.targetTitle.toLocaleLowerCase().includes(needle)
    || (entry.targetId?.toLocaleLowerCase().includes(needle) ?? false)
    || (entry.detail?.toLocaleLowerCase().includes(needle) ?? false)
    || (entry.aliases?.some((alias) => alias.toLocaleLowerCase().includes(needle)) ?? false)
  )
}

function strippedKindQuery(kind: string, needle: string): string | null {
  if (kind === 'cl' && needle.startsWith('!')) return needle.slice(1)
  if ((kind === 'issue' || kind === 'doc') && needle.startsWith('#')) return needle.slice(1)
  if (kind === 'user' && needle.startsWith('@')) return needle.slice(1)
  return null
}

/** Case-insensitive match against title, id, detail, aliases, and kind prefix (`!`/`#`/`@`). */
export function matchesTitleIndexEntry(entry: SearchableTitleEntry, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return true
  if (entryMatchesNeedle(entry, needle)) return true
  const stripped = strippedKindQuery(entry.kind, needle)
  if (stripped === null) return false
  if (!stripped) return entry.kind === 'cl' || entry.kind === 'user'
  return entryMatchesNeedle(entry, stripped)
}

function entryStartsWithNeedle(entry: SearchableTitleEntry, needle: string): boolean {
  const check = (value: string) =>
    entry.targetTitle.toLocaleLowerCase().startsWith(value)
    || (entry.targetId?.toLocaleLowerCase().startsWith(value) ?? false)
    || (entry.detail?.toLocaleLowerCase().startsWith(value) ?? false)
    || (entry.aliases?.some((alias) => alias.toLocaleLowerCase().startsWith(value)) ?? false)
  if (check(needle)) return true
  const stripped = strippedKindQuery(entry.kind, needle)
  return stripped ? check(stripped) : false
}

/** Filters and ranks candidates for interactive `[[`, `#`, `!`, and `@` typeaheads. */
export function rankTitleIndexCandidates<T extends SearchableTitleEntry>(
  candidates: readonly T[],
  query: string,
): T[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return [...candidates]
  return candidates
    .filter((candidate) => matchesTitleIndexEntry(candidate, needle))
    .sort((left, right) => {
      const leftStarts = entryStartsWithNeedle(left, needle)
      const rightStarts = entryStartsWithNeedle(right, needle)
      if (leftStarts !== rightStarts) return leftStarts ? -1 : 1
      return left.targetTitle.localeCompare(right.targetTitle)
    })
}

/** Case-insensitive substring filter over a title index. */
export function searchTitleIndex(entries: readonly TitleIndexEntry[], query: string, limit = 8): TitleIndexEntry[] {
  const needle = query.trim().toLocaleLowerCase()
  const matched = needle
    ? entries.filter((entry) => matchesTitleIndexEntry(entry, needle))
    : entries
  return matched.slice(0, limit)
}
