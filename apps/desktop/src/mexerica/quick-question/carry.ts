import { t } from '../../i18n'

import { privateLink } from './privateLink.ts'
import { readingLabel } from './readingLabel.ts'

import type { QuickQuestionSource } from '../../../shared/mexerica/quick-question.ts'

const MARK = /\[(\d{1,3})\]/g

/** Source numbers the excerpt cites, in first-seen order, ignoring any other `[n]`. */
export function citedIds(excerpt: string, ids: readonly number[]): number[] {
  const known = new Set(ids)
  const found: number[] = []

  for (const match of excerpt.matchAll(MARK)) {
    const id = Number(match[1])

    if (known.has(id) && !found.includes(id)) found.push(id)
  }

  return found
}

/** Checked at first open: cited pages, never a private link. */
export function initialChecks(excerpt: string, sources: readonly QuickQuestionSource[]): number[] {
  return citedIds(
    excerpt,
    sources.map(({ id }) => id),
  ).filter((id) => {
    const source = sources.find((item) => item.id === id)

    return source ? !privateLink(source.url) : false
  })
}

/** The answer text, or the selection when it sits inside the answer. */
export function excerptFromSelection(root: HTMLElement | null, whole: string): string {
  const view = root?.ownerDocument.defaultView ?? globalThis
  const selection = view.getSelection?.()

  if (!selection || selection.rangeCount === 0 || selection.isCollapsed || !root) return whole
  const node = selection.anchorNode

  if (!node || !root.contains(node)) return whole
  const text = selection.toString().trim()

  return text || whole
}

function line(source: QuickQuestionSource, address: boolean): string {
  const parts = [`[${String(source.id)}] ${source.title}`]

  if (address) parts.push(source.url)
  parts.push(readingLabel(source.reading))

  return parts.join(' — ')
}

/** Plain text for a draft. A private link keeps its title and drops the address. */
export function plainCarry(
  question: string,
  excerpt: string,
  sources: readonly QuickQuestionSource[],
): string {
  return [
    t('Question'),
    question,
    '',
    t('Excerpt'),
    excerpt,
    '',
    t('Cited sources'),
    ...sources.map((source) => line(source, !privateLink(source.url))),
  ].join('\n')
}

function fence(value: string): string {
  let size = 3

  while (value.includes('`'.repeat(size))) size += 1
  const mark = '`'.repeat(size)

  return `${mark}text\n${value}\n${mark}`
}

/** Markdown punctuation, HTML and a bare address, so none of it becomes active. */
export function disarm(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/(https?)(:)/gi, '$1\u200b$2')
    .replace(/\b(www)(\.)/gi, '$1\u200b$2')
    .replace(/[\\`*_{}[\]()#+!|]/g, '\\$&')
}

function linked(source: QuickQuestionSource): string {
  const title = disarm(source.title)
  const state = disarm(readingLabel(source.reading))

  if (privateLink(source.url)) return `[${String(source.id)}] ${title} — ${state}`
  const url = source.url.replace(/[()<>\s]/g, (char) => encodeURIComponent(char))

  return `[${String(source.id)}] [${title}](${url}) — ${state}`
}

/**
 * Markdown for a personal copy. Question, excerpt and titles are fenced or escaped. Only a
 * checked public source address is a link.
 */
export function driveMarkdown(
  question: string,
  excerpt: string,
  sources: readonly QuickQuestionSource[],
): string {
  return [
    `## ${disarm(t('Question'))}`,
    '',
    fence(question),
    '',
    `## ${disarm(t('Excerpt'))}`,
    '',
    fence(excerpt),
    '',
    `## ${disarm(t('Cited sources'))}`,
    '',
    ...sources.map(linked),
  ].join('\n')
}

function fenceMark(row: string): string | undefined {
  if (!row.endsWith('text') || row.length < 7) return undefined
  const mark = row.slice(0, -4)

  for (const char of mark) if (char !== '`') return undefined

  return mark
}

/** Drops fenced question and excerpt text, so only what a reader can activate remains. */
function outsideFences(markdown: string): string {
  const kept: string[] = []
  let open = ''

  for (const row of markdown.split('\n')) {
    const mark = fenceMark(row)

    if (!open && mark) {
      open = mark
      continue
    }
    if (open && row === open) {
      open = ''
      continue
    }
    if (!open) kept.push(row)
  }

  return kept.join('\n')
}

/** Link targets and raw HTML that a Markdown reader would activate, ignoring fenced text. */
export function activeDestinations(markdown: string): string[] {
  const outside = outsideFences(markdown)
  const links = [...outside.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map((match) => match[1] ?? '')
  const images = [...outside.matchAll(/!\[[^\]]*\]\([^)]+\)/g)].map((match) => match[0])
  const html = [...outside.matchAll(/<(?:img|a)\b[^>]*>/gi)].map((match) => match[0])
  const bare = [...outside.matchAll(/(?<![(])https?:\/\/[^\s)]+/g)].map((match) => match[0])

  return [...links, ...images, ...html, ...bare]
}
