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
  const anchor = selection.anchorNode
  const focus = selection.focusNode

  if (!anchor || !focus || !root.contains(anchor) || !root.contains(focus)) return whole
  const range = selection.getRangeAt?.(0)
  const text = range ? selectedText(range.cloneContents()) : selection.toString()

  return text.trim() || whole
}

/** With the `[n]` buttons: `Selection.toString` leaves out what CSS keeps unselectable. */
function selectedText(fragment: DocumentFragment): string {
  return [...fragment.childNodes]
    .map((node) => `${node.textContent ?? ''}${node.nodeName === 'P' ? '\n\n' : ''}`)
    .join('')
}

/** A private source's title can be its own address: then it says no more than "Private link". */
export function carriedTitle({ title, url }: QuickQuestionSource): string {
  if (!privateLink(url)) return title
  const host = URL.canParse(url) ? new URL(url).hostname.replace(/^\[|\]$/g, '') : ''
  const said = title.toLowerCase()
  const leaks = [url, host].some((part) => part && said.includes(part.toLowerCase()))

  return leaks ? t('Private link') : title
}

function oneLine(value: string): string {
  return value
    .replace(/[\r\n]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
}

function line(source: QuickQuestionSource, address: boolean): string {
  const parts = [`[${String(source.id)}] ${oneLine(carriedTitle(source))}`]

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
  const rows = [t('Question'), question, '', t('Excerpt'), excerpt]

  if (sources.length > 0)
    rows.push(
      '',
      t('Cited sources'),
      ...sources.map((source) => line(source, !privateLink(source.url))),
    )

  return rows.join('\n')
}

function fence(value: string): string {
  let size = 3

  while (value.includes('`'.repeat(size))) size += 1
  const mark = '`'.repeat(size)

  return `${mark}text\n${value}\n${mark}`
}

/** Markdown punctuation, HTML and a bare address, so none of it becomes active. */
export function disarm(value: string): string {
  return oneLine(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/@/g, '\u200b@')
    .replace(/(https?)(:)/gi, '$1\u200b$2')
    .replace(/\b(www)(\.)/gi, '$1\u200b$2')
    .replace(/[\\`*_{}[\]()#+!|]/g, '\\$&')
}

const LINK_MARKS: Record<string, string> = {
  '(': '%28',
  ')': '%29',
  '<': '%3C',
  '>': '%3E',
  '\\': '%5C',
  ' ': '%20',
  '`': '%60',
}

function linkAddress(address: string): string | undefined {
  try {
    return new URL(address).href.replace(/[()<>\\ `]/g, (char) => LINK_MARKS[char] ?? char)
  } catch {
    return undefined
  }
}

function linked(source: QuickQuestionSource): string {
  const title = disarm(carriedTitle(source))
  const state = disarm(readingLabel(source.reading))
  const url = privateLink(source.url) ? undefined : linkAddress(source.url)

  if (!url) return `[${String(source.id)}] ${title} — ${state}`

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
  const rows = [
    `## ${disarm(t('Question'))}`,
    '',
    fence(question),
    '',
    `## ${disarm(t('Excerpt'))}`,
    '',
    fence(excerpt),
  ]

  if (sources.length > 0)
    rows.push('', `## ${disarm(t('Cited sources'))}`, '', ...sources.map(linked))

  return rows.join('\n')
}
