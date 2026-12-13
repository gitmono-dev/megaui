import { describe, expect, it } from 'vitest'
import {
  extractLexicalMentionTargets,
  extractTextMentionHandles,
  isLexicalStateEmpty,
  isValidMegaLexicalJson,
  lexicalJsonToChatSegments,
  lexicalJsonToMarkdown,
  markdownToLexicalJson,
} from './markdown-bridge'

describe('markdown-bridge', () => {
  it.each([4, 5])('preserves %i-backtick Markdown fences around nested code', (length) => {
    const fence = '`'.repeat(length)
    const source = [fence + 'markdown', '```rust', 'fn main() {}', '```', '', fence].join('\n')
    const json = markdownToLexicalJson(source)
    expect(JSON.parse(json).root.children).toMatchObject([{ language: 'markdown', fenceLength: length }])
    expect(lexicalJsonToMarkdown(json)).toBe(source)
  })

  it('round-trips headings, todos, lists, and code blocks into MegaBlockNode JSON', () => {
    const md = '# Heading\n- [ ] Open item\n- [x] Done item\n1. First step\n- Bullet\n> Quote'
    const json = markdownToLexicalJson(md)
    expect(isValidMegaLexicalJson(json)).toBe(true)
    expect(isLexicalStateEmpty(json)).toBe(false)
    expect(lexicalJsonToMarkdown(json)).toBe(md)
  })

  it('extracts @user mega-ref nodes and inline @handles into chat segments and mention targets', () => {
    const lexicalJson = JSON.stringify({
      root: {
        type: 'root',
        version: 1,
        children: [
          {
            type: 'mega-block',
            version: 1,
            blockId: 'blk1',
            variant: 'text',
            collapsed: false,
            children: [
              { type: 'text', version: 1, text: 'Hello ', format: 0 },
              {
                type: 'mega-ref',
                version: 1,
                ref: { kind: 'user', notation: 'wikilink', targetId: 'alice', targetTitle: 'Alice Chen' },
              },
              { type: 'text', version: 1, text: ' and @bob, ignore a+@example.com', format: 0 },
            ],
          },
        ],
      },
    })

    expect(extractLexicalMentionTargets(lexicalJson)).toEqual([
      { id: 'alice', handle: 'Alice Chen' },
      { handle: 'bob' },
    ])
    expect(extractTextMentionHandles('ping @bob.smith and test@example.com')).toEqual(['bob.smith'])
    expect(lexicalJsonToChatSegments(lexicalJson)).toEqual([
      { type: 'text', text: 'Hello ' },
      { type: 'user-ref', username: 'alice' },
      { type: 'text', text: ' and ' },
      { type: 'user-ref', username: 'bob' },
      { type: 'text', text: ', ignore a+@example.com' },
    ])
  })

  it('detects empty lexical states', () => {
    const empty = markdownToLexicalJson('   ')
    expect(isValidMegaLexicalJson(empty)).toBe(true)
    expect(isLexicalStateEmpty(empty)).toBe(true)
  })

  it('round-trips safe standalone markdown images into mega-image nodes', () => {
    const md = '![Chart](https://example.com/a.png)'
    const json = markdownToLexicalJson(md)
    expect(json).toContain('"type":"mega-image"')
    expect(lexicalJsonToMarkdown(json)).toBe(md)
    expect(isLexicalStateEmpty(json)).toBe(false)

    const unsafe = markdownToLexicalJson('![Bad](javascript:alert(1))')
    expect(unsafe).not.toContain('"type":"mega-image"')
  })
})
