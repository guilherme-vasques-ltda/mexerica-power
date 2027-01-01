// How a Wiki part's text becomes what the reader sees and what the editor saves.
import { isWikiTarget, mapLinks } from './links.ts'

import type { WikiBlock, WikiPage } from '../../../../shared/mexerica/project-wiki.ts'

/** Replaces each `[label](wiki:id)` with the page's app address; unknown pages become plain label. */
export function rewriteWikiLinks(
  markdown: string,
  pages: readonly Pick<WikiPage, 'id'>[],
  hrefFor: (pageId: string) => string,
): string {
  const known = new Set(pages.map((page) => page.id))

  return mapLinks(markdown, (label, target) => {
    if (!isWikiTarget(target)) return `[${label}](${target})`
    const id = target.slice(5)

    return known.has(id) ? `[${label}](${hrefFor(id)})` : label
  })
}

/** Marks of the part the editor cannot show: fences and tables stay in the saved Markdown. */
export const hasHiddenParts = (markdown: string) => /```|^\|/m.test(markdown)

const proseLinks = (markdown: string) =>
  mapLinks(markdown, (label, target) => (isWikiTarget(target) ? label : `[${label}](${target})`))

/** The part's text as the editor opens it: no links, tables, diagrams or bold marks. */
export function proseOf(markdown: string): string {
  return proseLinks(
    markdown
      .replace(/```[\s\S]*?```/g, '')
      .split('\n')
      .filter((line) => !line.startsWith('|'))
      .join('\n'),
  )
    .replace(/\*\*/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** How the book opens: the first lines of its first page, without marks or links. */
export function openingOf(pages: readonly WikiPage[], blocks: readonly WikiBlock[]): string {
  const first = pages.find((page) => !page.parent)
  const block = blocks.find((row) => row.page === first?.id && !row.heading)

  return block ? (plainOf(block.text).split('\n\n')[0] ?? '') : ''
}

const plainOf = (markdown: string) =>
  mapLinks(proseOf(textOnlyImages(markdown)), (label) => label).replaceAll('`', '')

/** The saved Markdown: the typed text with its old Wiki links and its diagrams and tables back. */
export function restoreMarkdown(typed: string, original: string): string {
  let markdown = typed.trim()

  const links: [string, string][] = []

  mapLinks(original, (label, target) => {
    if (isWikiTarget(target)) links.push([label, target.slice(5)])

    return ''
  })
  for (const [label, id] of links)
    if (!markdown.includes(`](wiki:${id})`))
      markdown = markdown.replace(label, () => `[${label}](wiki:${id})`)
  const kept = original.match(/```[\s\S]*?```|(?:^\|.*\n?)+/gm) ?? []

  return markdown + kept.map((part) => `\n\n${part}`).join('')
}

/** What stays of the old text when a part cannot be undone: its heading, or the page's start. */
export const partLabel = (part: { title: string; heading?: string }) =>
  part.heading ? `${part.title} · ${part.heading}` : part.title

const altOf = (tag: string) => {
  const match = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/iu.exec(tag)

  return match?.[1] ?? match?.[2] ?? match?.[3] ?? ''
}

const unescapeAlt = (alt: string) => alt.replace(/\\([[\]\\])/gu, '$1')

function closingBracket(text: string, from: number): number {
  for (let i = from; i < text.length; i++) {
    if (text[i] === '\\') {
      i++
      continue
    }
    if (text[i] === ']') return i
  }

  return -1
}

function closingParen(text: string, from: number): number {
  let depth = 0

  for (let i = from; i < text.length; i++) {
    const character = text[i]

    if (character === '\\') {
      i++
      continue
    }
    if (character === '(') depth++
    else if (character === ')') {
      if (depth === 0) return i
      depth--
    }
  }

  return -1
}

function markdownImagesToAlt(text: string): string {
  let out = ''
  let at = 0

  while (at < text.length) {
    const start = text.indexOf('![', at)

    if (start < 0) return out + text.slice(at)
    const close = closingBracket(text, start + 2)

    if (close < 0) {
      out += text.slice(at, start + 2)
      at = start + 2
      continue
    }
    const syntax = text[close + 1]

    if (syntax !== '(' && syntax !== '[') {
      out += text.slice(at, start + 2)
      at = start + 2
      continue
    }
    const end = syntax === '(' ? closingParen(text, close + 2) : closingBracket(text, close + 2)

    if (end < 0) {
      out += text.slice(at, start + 2)
      at = start + 2
      continue
    }
    out += text.slice(at, start) + unescapeAlt(text.slice(start + 2, close))
    at = end + 1
  }

  return out
}

/** Markdown and HTML images become only their alt text, so the book never requests an image. */
export function textOnlyImages(markdown: string): string {
  return markdown
    .split(/(```[\s\S]*?```)/gu)
    .map((part, index) => {
      if (index % 2 === 1) return part

      return markdownImagesToAlt(part.replace(/<img\b[^>]*>/giu, (tag) => altOf(tag)))
    })
    .join('')
}
