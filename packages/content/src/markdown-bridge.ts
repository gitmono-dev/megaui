import {
  generateBlockId,
  isBlockId,
  parseRefs,
  type ChatSegment,
} from '@megaui/core'
import { formatRoamImage, parseRoamImageSource } from './nodes/image-node'

export interface LexicalMentionTarget {
  id?: string
  handle: string
}

interface SerializedNodeLike {
  type?: unknown
  text?: unknown
  format?: unknown
  children?: unknown
  variant?: unknown
  blockId?: unknown
  listKind?: unknown
  language?: unknown
  fenceLength?: unknown
  url?: unknown
  ref?: unknown
  blockRef?: unknown
  targetDocId?: unknown
  targetBlockId?: unknown
  label?: unknown
  embed?: unknown
  image?: unknown
}

const FORMAT_BOLD = 1
const FORMAT_ITALIC = 2
const FORMAT_STRIKETHROUGH = 4
const FORMAT_CODE = 16
const FORMAT_HIGHLIGHT = 128

const SAFE_MENTION_TEXT = /(?:^|[\s([{"'“‘])@([A-Za-z0-9._\-\p{L}\p{N}]+)/gu
const EMAIL_CHAR_BEFORE = /[A-Za-z0-9_+.-]/

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function parseLexicalRoot(raw: string | undefined | null): SerializedNodeLike | null {
  if (!raw || typeof raw !== 'string') return null
  try {
    const parsed = JSON.parse(raw) as { root?: unknown }
    if (!isRecord(parsed) || !isRecord(parsed.root)) return null
    return parsed.root as SerializedNodeLike
  } catch {
    return null
  }
}

export function isValidMegaLexicalJson(raw: string | undefined | null): raw is string {
  const root = parseLexicalRoot(raw)
  if (!root || !Array.isArray(root.children) || root.children.length === 0) return false
  return root.children.some((child) => isRecord(child) && typeof child.type === 'string' && (child.type === 'mega-block' || child.type.startsWith('mega-')))
}

function formatTextWithBitmask(text: string, format: unknown): string {
  if (!text) return ''
  const bits = typeof format === 'number' ? format : 0
  let out = text
  if (bits & FORMAT_CODE) out = `\`${out}\``
  if (bits & FORMAT_HIGHLIGHT) out = `^^${out}^^`
  if (bits & FORMAT_STRIKETHROUGH) out = `~~${out}~~`
  if (bits & FORMAT_ITALIC) out = `*${out}*`
  if (bits & FORMAT_BOLD) out = `**${out}**`
  return out
}

function parseRefPayload(node: SerializedNodeLike): { kind: string; targetId?: string; targetTitle: string; notation?: string } | null {
  if (!isRecord(node.ref)) return null
  const kind = typeof node.ref.kind === 'string' ? node.ref.kind : ''
  const targetTitle = typeof node.ref.targetTitle === 'string' ? node.ref.targetTitle : ''
  const targetId = typeof node.ref.targetId === 'string' && node.ref.targetId.trim() ? node.ref.targetId.trim() : undefined
  const notation = typeof node.ref.notation === 'string' ? node.ref.notation : undefined
  if (!kind) return null
  return { kind, targetId, targetTitle, notation }
}

function serializeInlineNodeToMarkdown(node: SerializedNodeLike): string {
  const type = typeof node.type === 'string' ? node.type : ''
  if (type === 'text') {
    const raw = typeof node.text === 'string' ? node.text : ''
    return formatTextWithBitmask(raw, node.format)
  }
  if (type === 'linebreak') return '\n'
  if (type === 'mega-roam-macro') {
    return typeof node.text === 'string' ? node.text : ''
  }
  if (type === 'mega-ref') {
    const ref = parseRefPayload(node)
    if (!ref) return ''
    if (ref.kind === 'user') {
      const handle = (ref.targetId ?? ref.targetTitle).replace(/^@/, '').trim()
      return handle ? `@${handle}` : ''
    }
    if (ref.kind === 'doc') {
      return ref.notation === 'tag' ? `#${ref.targetTitle}` : `[[${ref.targetTitle}]]`
    }
    if (ref.kind === 'issue') {
      const num = ref.targetId ?? ref.targetTitle.replace(/^#/, '')
      return `#${num}`
    }
    if (ref.kind === 'cl') {
      const target = ref.targetId ?? ref.targetTitle.replace(/^!/, '')
      return `!${target}`
    }
    return ref.targetTitle
  }
  if (type === 'mega-block-ref') {
    const ref = isRecord(node.blockRef) ? node.blockRef : null
    const targetBlockId = ref && typeof ref.targetBlockId === 'string' ? ref.targetBlockId : ''
    return targetBlockId ? `((${targetBlockId}))` : ''
  }
  if (type === 'mega-embed') {
    if (typeof node.text === 'string' && node.text.trim()) return node.text.trim()
    const embed = isRecord(node.embed) ? node.embed : null
    const targetDocId = typeof node.targetDocId === 'string' ? node.targetDocId : (embed && typeof embed.targetDocId === 'string' ? embed.targetDocId : '')
    const targetBlockId = typeof node.targetBlockId === 'string' ? node.targetBlockId : (embed && typeof embed.targetBlockId === 'string' ? embed.targetBlockId : undefined)
    if (targetBlockId) return `{{[[embed]]: ((${targetBlockId}))}}`
    if (targetDocId) return `{{[[embed]]: [[${targetDocId}]]}}`
    return ''
  }
  if (type === 'mega-image') {
    if (typeof node.text === 'string' && node.text.trim()) return node.text.trim()
    const img = isRecord(node.image) ? node.image : null
    if (img && typeof img.src === 'string') {
      const alt = typeof img.alt === 'string' ? img.alt : ''
      return `![${alt}](${img.src})`
    }
    return ''
  }
  if (type === 'link' || type === 'autolink') {
    const url = typeof node.url === 'string' ? node.url : ''
    const children = Array.isArray(node.children) ? node.children : []
    const label = children.map((child) => isRecord(child) ? serializeInlineNodeToMarkdown(child) : '').join('')
    if (!url) return label
    if (!label || label === url) return url
    return `[${label}](${url})`
  }
  if (Array.isArray(node.children)) {
    return node.children.map((child) => isRecord(child) ? serializeInlineNodeToMarkdown(child) : '').join('')
  }
  return typeof node.text === 'string' ? node.text : ''
}

function collectBlockMarkdownLines(node: SerializedNodeLike, depth: number, lines: string[], orderedIndex = 1): void {
  const type = typeof node.type === 'string' ? node.type : ''
  const indent = depth > 0 ? '  '.repeat(depth) : ''

  if (type === 'mega-hr-block') {
    lines.push(`${indent}---`)
    return
  }

  if (type === 'mega-code-block') {
    const lang = typeof node.language === 'string' ? node.language : ''
    const children = Array.isArray(node.children) ? node.children : []
    const code = children.map((child) => {
      if (!isRecord(child)) return ''
      if (child.type === 'linebreak') return '\n'
      return typeof child.text === 'string' ? child.text : ''
    }).join('')
    const width = node.fenceLength
    let length = typeof width === 'number' && Number.isSafeInteger(width) && width >= 3 && width <= 128 ? width : 3
    for (const match of code.matchAll(/^\s*(`{3,})\s*$/gm)) length = Math.max(length, match[1]!.length + 1)
    const fence = '`'.repeat(length)
    lines.push(`${indent}${fence}${lang}\n${code}\n${indent}${fence}`)
    return
  }

  if (type === 'mega-block') {
    const children = Array.isArray(node.children) ? node.children.filter(isRecord) : []
    const inlineChildren: SerializedNodeLike[] = []
    const nestedBlocks: SerializedNodeLike[] = []
    let macroPrefix = ''

    for (const child of children) {
      const childType = typeof child.type === 'string' ? child.type : ''
      if (childType === 'mega-block' || childType === 'mega-code-block' || childType === 'mega-hr-block' || childType === 'mega-table-block') {
        nestedBlocks.push(child)
      } else if (childType === 'mega-roam-macro') {
        const macro = typeof child.text === 'string' ? child.text : ''
        if (macro === '{{[[DONE]]}}') macroPrefix = '[x] '
        else if (macro === '{{[[TODO]]}}') macroPrefix = '[ ] '
      } else {
        inlineChildren.push(child)
      }
    }

    const inlineText = inlineChildren.map(serializeInlineNodeToMarkdown).join('').trimEnd()
    const variant = typeof node.variant === 'string' ? node.variant : 'text'
    const listKind = typeof node.listKind === 'string' ? node.listKind : null

    if (inlineText || macroPrefix || nestedBlocks.length === 0) {
      let prefix = ''
      if (variant === 'h1') prefix = '# '
      else if (variant === 'h2') prefix = '## '
      else if (variant === 'h3') prefix = '### '
      else if (variant === 'quote') prefix = '> '
      else if (macroPrefix) prefix = `- ${macroPrefix}`
      else if (listKind === 'ordered') prefix = `${orderedIndex}. `
      else if (listKind === 'bullet' || depth > 0) prefix = '- '
      lines.push(`${indent}${prefix}${inlineText}`.trimEnd())
    }

    let childOrder = 1
    for (const nested of nestedBlocks) {
      const nextDepth = inlineText || macroPrefix ? depth + 1 : depth
      collectBlockMarkdownLines(nested, nextDepth, lines, childOrder)
      if (nested.listKind === 'ordered') childOrder += 1
      else childOrder = 1
    }
    return
  }

  if (Array.isArray(node.children)) {
    let order = 1
    for (const child of node.children) {
      if (!isRecord(child)) continue
      collectBlockMarkdownLines(child, depth, lines, order)
      if (child.listKind === 'ordered') order += 1
      else order = 1
    }
  }
}

export function lexicalJsonToMarkdown(raw: string): string {
  const root = parseLexicalRoot(raw)
  if (!root) return raw
  const lines: string[] = []
  collectBlockMarkdownLines(root, 0, lines)
  return lines.join('\n').trim()
}

function makeTextNodeJson(text: string, format = 0): Record<string, unknown> {
  return {
    detail: 0,
    format,
    mode: 'normal',
    style: '',
    text,
    type: 'text',
    version: 1,
  }
}

function makeMegaBlockJson(
  children: Record<string, unknown>[],
  options: {
    variant?: 'text' | 'h1' | 'h2' | 'h3' | 'quote'
    listKind?: 'bullet' | 'ordered' | null
    todoChecked?: boolean
  } = {},
): Record<string, unknown> {
  const fullChildren = [...children]
  if (options.todoChecked !== undefined) {
    fullChildren.unshift({
      type: 'mega-roam-macro',
      text: options.todoChecked ? '{{[[DONE]]}}' : '{{[[TODO]]}}',
      version: 1,
    })
  }
  return {
    children: fullChildren,
    direction: null,
    format: '',
    indent: 0,
    type: 'mega-block',
    version: 1,
    blockId: generateBlockId(),
    variant: options.variant ?? 'text',
    collapsed: false,
    ...(options.listKind ? { listKind: options.listKind } : {}),
  }
}

function isSafeRoamImageUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

export function markdownToLexicalJson(markdown: string): string {
  const normalized = markdown.replace(/\r\n/g, '\n')
  const rawLines = normalized.split('\n')
  const blocks: Record<string, unknown>[] = []

  let index = 0
  while (index < rawLines.length) {
    const line = rawLines[index] ?? ''
    const trimmed = line.trim()

    const fence = /^`{3,}/.exec(trimmed)?.[0]
    if (fence) {
      const lang = trimmed.slice(fence.length).trim()
      const codeLines: string[] = []
      index += 1
      while (index < rawLines.length) {
        const candidate = (rawLines[index] ?? '').trim()
        if (candidate.startsWith(fence) && /^`+$/.test(candidate)) break
        codeLines.push(rawLines[index] ?? '')
        index += 1
      }
      const codeChildren: Record<string, unknown>[] = []
      codeLines.forEach((codeLine, lineIdx) => {
        if (lineIdx > 0) codeChildren.push({ type: 'linebreak', version: 1 })
        if (codeLine) codeChildren.push(makeTextNodeJson(codeLine))
      })
      blocks.push({
        children: codeChildren,
        direction: null,
        format: '',
        indent: 0,
        type: 'mega-code-block',
        ...(fence.length > 3 ? { fenceLength: fence.length } : {}),
        version: 1,
        blockId: generateBlockId(),
        language: lang,
      })
      index += 1
      continue
    }

    if (trimmed === '---' || trimmed === '***') {
      blocks.push({
        children: [],
        direction: null,
        format: '',
        indent: 0,
        type: 'mega-hr-block',
        version: 1,
        blockId: generateBlockId(),
      })
      index += 1
      continue
    }

    const todoMatch = /^\s*(?:[-*]\s+)?\[([ xX])\]\s*(.*)$/.exec(line)
    if (todoMatch) {
      const checked = todoMatch[1]!.toLowerCase() === 'x'
      const body = todoMatch[2] ?? ''
      blocks.push(makeMegaBlockJson(body ? [makeTextNodeJson(body)] : [], { todoChecked: checked }))
      index += 1
      continue
    }

    const headingMatch = /^(#{1,3})\s+(.*)$/.exec(trimmed)
    if (headingMatch) {
      const level = headingMatch[1]!.length
      const variant = level === 1 ? 'h1' : level === 2 ? 'h2' : 'h3'
      blocks.push(makeMegaBlockJson(headingMatch[2] ? [makeTextNodeJson(headingMatch[2])] : [], { variant }))
      index += 1
      continue
    }

    const quoteMatch = /^>\s*(.*)$/.exec(trimmed)
    if (quoteMatch) {
      blocks.push(makeMegaBlockJson(quoteMatch[1] ? [makeTextNodeJson(quoteMatch[1])] : [], { variant: 'quote' }))
      index += 1
      continue
    }

    const orderedMatch = /^\s*\d+\.\s+(.*)$/.exec(line)
    if (orderedMatch) {
      blocks.push(makeMegaBlockJson(orderedMatch[1] ? [makeTextNodeJson(orderedMatch[1])] : [], { listKind: 'ordered' }))
      index += 1
      continue
    }

    const bulletMatch = /^\s*[-*]\s+(.*)$/.exec(line)
    if (bulletMatch) {
      blocks.push(makeMegaBlockJson(bulletMatch[1] ? [makeTextNodeJson(bulletMatch[1])] : [], { listKind: 'bullet' }))
      index += 1
      continue
    }

    const imageMatch = parseRoamImageSource(trimmed)
    if (imageMatch && isSafeRoamImageUrl(imageMatch.src)) {
      blocks.push(
        makeMegaBlockJson([
          {
            type: 'mega-image',
            text: formatRoamImage(imageMatch),
            version: 1,
          },
        ]),
      )
      index += 1
      continue
    }

    blocks.push(makeMegaBlockJson(line ? [makeTextNodeJson(line)] : []))
    index += 1
  }

  if (blocks.length === 0) {
    blocks.push(makeMegaBlockJson([]))
  }

  return JSON.stringify({
    root: {
      children: blocks,
      direction: null,
      format: '',
      indent: 0,
      type: 'root',
      version: 1,
    },
  })
}

function appendPlainTextSegments(text: string, out: ChatSegment[]): void {
  if (!text) return
  for (const token of parseRefs(text)) {
    if (token.kind === 'user') {
      out.push({ type: 'user-ref', username: token.username })
    } else if (token.kind === 'issue') {
      out.push({ type: 'issue-ref', number: token.number })
    } else if (token.kind === 'cl') {
      if (token.publicId) out.push({ type: 'cl-ref', publicId: token.publicId })
      else if (token.number) out.push({ type: 'cl-ref', number: token.number })
    } else {
      out.push({ type: 'text', text: token.raw })
    }
  }
}

export function textToChatSegments(text: string): ChatSegment[] {
  const out: ChatSegment[] = []
  appendPlainTextSegments(text, out)
  return out.length > 0 ? out : [{ type: 'text', text }]
}

function walkNodeToSegments(node: SerializedNodeLike, out: ChatSegment[]): void {
  const type = typeof node.type === 'string' ? node.type : ''
  if (type === 'text') {
    const raw = typeof node.text === 'string' ? node.text : ''
    appendPlainTextSegments(raw, out)
    return
  }
  if (type === 'linebreak') {
    out.push({ type: 'text', text: '\n' })
    return
  }
  if (type === 'mega-ref') {
    const ref = parseRefPayload(node)
    if (!ref) return
    if (ref.kind === 'user') {
      const username = (ref.targetId ?? ref.targetTitle).replace(/^@/, '').trim()
      if (username) out.push({ type: 'user-ref', username })
      return
    }
    if (ref.kind === 'issue') {
      const n = Number(ref.targetId ?? ref.targetTitle.replace(/^#/, ''))
      if (Number.isSafeInteger(n) && n > 0) {
        out.push({ type: 'issue-ref', number: n })
        return
      }
    }
    if (ref.kind === 'cl') {
      const target = ref.targetId ?? ref.targetTitle.replace(/^!/, '')
      if (isBlockId(target)) {
        out.push({ type: 'cl-ref', publicId: target })
        return
      }
      const n = Number(target)
      if (Number.isSafeInteger(n) && n > 0) {
        out.push({ type: 'cl-ref', number: n })
        return
      }
    }
    out.push({ type: 'text', text: serializeInlineNodeToMarkdown(node) })
    return
  }
  if (type === 'mega-code-block') {
    const lang = typeof node.language === 'string' && node.language.trim() ? node.language.trim() : undefined
    const children = Array.isArray(node.children) ? node.children : []
    const text = children.map((child) => {
      if (!isRecord(child)) return ''
      if (child.type === 'linebreak') return '\n'
      return typeof child.text === 'string' ? child.text : ''
    }).join('')
    out.push({ type: 'code', ...(lang ? { language: lang } : {}), text })
    return
  }
  if (type === 'link' || type === 'autolink') {
    const url = typeof node.url === 'string' ? node.url : ''
    const label = Array.isArray(node.children)
      ? node.children.map((c) => isRecord(c) ? serializeInlineNodeToMarkdown(c) : '').join('')
      : ''
    if (url) {
      out.push({ type: 'link', url, text: label || url })
      return
    }
  }
  if (type === 'mega-image' || type === 'mega-block-ref' || type === 'mega-embed' || type === 'mega-hr-block') {
    const md = serializeInlineNodeToMarkdown(node)
    if (md) out.push({ type: 'text', text: md })
    return
  }
  if (Array.isArray(node.children)) {
    const children = node.children.filter(isRecord)
    children.forEach((child, idx) => {
      if (type === 'root' && idx > 0 && child.type === 'mega-block') {
        out.push({ type: 'text', text: '\n' })
      }
      walkNodeToSegments(child, out)
    })
  }
}

export function lexicalJsonToChatSegments(raw: string): ChatSegment[] {
  const root = parseLexicalRoot(raw)
  if (!root) return textToChatSegments(raw)
  const segments: ChatSegment[] = []
  walkNodeToSegments(root, segments)
  // Merge adjacent plain text segments for clean storage/display.
  const merged: ChatSegment[] = []
  for (const segment of segments) {
    const prev = merged[merged.length - 1]
    if (segment.type === 'text' && prev?.type === 'text') {
      merged[merged.length - 1] = { type: 'text', text: prev.text + segment.text }
    } else {
      merged.push(segment)
    }
  }
  return merged.length > 0 ? merged : [{ type: 'text', text: lexicalJsonToMarkdown(raw) || raw }]
}

export function extractTextMentionHandles(text: string): string[] {
  const handles = new Set<string>()
  SAFE_MENTION_TEXT.lastIndex = 0
  for (let match = SAFE_MENTION_TEXT.exec(text); match; match = SAFE_MENTION_TEXT.exec(text)) {
    const handle = match[1]?.trim()
    if (!handle) continue
    const atIndex = match.index + match[0].indexOf('@')
    const prev = atIndex > 0 ? text[atIndex - 1]! : ''
    if (prev && EMAIL_CHAR_BEFORE.test(prev) && !/[\s([{"'“‘]/.test(prev)) continue
    // Strip trailing punctuation like `.`, `,`, `:` when user wrote `@alice.` or `@alice:`
    const cleaned = handle.replace(/[.,;:!?]+$/, '')
    if (cleaned) handles.add(cleaned)
  }
  return [...handles]
}

export function extractLexicalMentionTargets(raw: string | undefined | null): LexicalMentionTarget[] {
  const root = parseLexicalRoot(raw)
  if (!root) return []
  const targets: LexicalMentionTarget[] = []
  const seen = new Set<string>()
  const push = (target: LexicalMentionTarget) => {
    const key = `${target.id ?? ''}\0${target.handle.toLowerCase()}`
    if (seen.has(key)) return
    seen.add(key)
    targets.push(target)
  }

  const walk = (node: SerializedNodeLike): void => {
    if (node.type === 'mega-ref') {
      const ref = parseRefPayload(node)
      if (ref?.kind === 'user') {
        const handle = ref.targetTitle.replace(/^@/, '').trim() || ref.targetId || ''
        if (ref.targetId || handle) push({ id: ref.targetId, handle })
      }
      return
    }
    if (node.type === 'text' && typeof node.text === 'string') {
      for (const handle of extractTextMentionHandles(node.text)) {
        push({ handle })
      }
      return
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        if (isRecord(child)) walk(child)
      }
    }
  }
  walk(root)
  return targets
}

export function isLexicalStateEmpty(raw: string | undefined | null): boolean {
  const root = parseLexicalRoot(raw)
  if (!root) return !raw?.trim()
  let hasContent = false
  const walk = (node: SerializedNodeLike): void => {
    if (hasContent) return
    const type = typeof node.type === 'string' ? node.type : ''
    if (type === 'text' && typeof node.text === 'string' && node.text.trim().length > 0) {
      hasContent = true
      return
    }
    if (type === 'mega-ref' || type === 'mega-block-ref' || type === 'mega-embed' || type === 'mega-image' || type === 'mega-hr-block' || type === 'mega-roam-macro') {
      hasContent = true
      return
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        if (isRecord(child)) walk(child)
      }
    }
  }
  walk(root)
  return !hasContent
}
