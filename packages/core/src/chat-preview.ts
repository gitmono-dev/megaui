/** Neutral token in persisted previews. Translate at the recipient's display boundary. */
export const CHAT_IMAGE_MARKER = '[Image]'

/** Replace image Markdown before clipping, including older previews cut off inside the URL. */
export function chatImagePreview(text: string): string {
  const opener = /!\[(?:\\.|[^\]\\\r\n])*\]\(/g
  let result = ''
  let cursor = 0
  for (let match = opener.exec(text); match; match = opener.exec(text)) {
    let depth = 1
    let end = opener.lastIndex
    while (end < text.length && depth > 0) {
      const char = text[end++]
      if (char === '\\') end++
      else if (char === '(') depth++
      else if (char === ')') depth--
    }
    if (depth && !text.endsWith('…') && !text.endsWith('...')) break
    result += text.slice(cursor, match.index) + CHAT_IMAGE_MARKER
    cursor = opener.lastIndex = end
  }
  return result + text.slice(cursor)
}
