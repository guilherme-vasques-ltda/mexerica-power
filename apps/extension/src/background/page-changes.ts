import { PROTECTED_FIELD } from './action-lock'

import type { DownloadReport } from './downloads'

export type PageState = {
  url: string
  title: string
  lines: string[]
  field?: string
}

export type PageDialog = { type: string; message: string; answer: 'accept' | 'dismiss' }

export type PageChanges = {
  nothingChanged?: true
  url?: { from: string; to: string }
  title?: { from: string; to: string }
  appeared?: string[]
  disappeared?: string[]
  field?: string
  dialogs?: PageDialog[]
  openedTabs?: { tabId: number; url: string }[]
  downloads?: DownloadReport[]
}

const MAX_LINES = 12
const MAX_LINE_LENGTH = 160

/** Reads what the page shows now; `ref` also reads that field back, unless it is protected. */
export function pageStateScript(ref?: string): string {
  return `(() => {
    const el = ${ref ? `globalThis.__mexericaRefs?.get(${JSON.stringify(ref)})` : 'null'};
    const lines = (document.body?.innerText || '').split('\\n').map((l) => l.replace(/\\s+/g, ' ').trim()).filter(Boolean).slice(0, 2000);
    const value = !el || !el.isConnected || ${PROTECTED_FIELD}(el) ? undefined : 'value' in el ? String(el.value) : el.isContentEditable ? el.innerText : undefined;
    return { url: location.href, title: document.title, lines, ...(value === undefined ? {} : { field: value.slice(0, 4000) }) };
  })()`
}

function onlyIn(lines: string[], other: string[]): string[] {
  const remaining = new Map<string, number>()

  for (const line of other) remaining.set(line, (remaining.get(line) ?? 0) + 1)

  return lines
    .filter((line) => {
      const count = remaining.get(line) ?? 0

      if (count === 0) return true
      remaining.set(line, count - 1)

      return false
    })
    .slice(0, MAX_LINES)
    .map((line) => line.slice(0, MAX_LINE_LENGTH))
}

export function describeChanges(
  before: PageState,
  after: PageState,
  extra: Pick<PageChanges, 'dialogs' | 'openedTabs' | 'downloads'> = {},
): PageChanges {
  const changes: PageChanges = {}
  const samePage = before.url.split('#')[0] === after.url.split('#')[0]

  if (before.url !== after.url) changes.url = { from: before.url, to: after.url }
  if (before.title !== after.title) changes.title = { from: before.title, to: after.title }
  if (samePage) {
    const appeared = onlyIn(after.lines, before.lines)
    const disappeared = onlyIn(before.lines, after.lines)

    if (appeared.length > 0) changes.appeared = appeared
    if (disappeared.length > 0) changes.disappeared = disappeared
    if (after.field !== undefined && after.field !== before.field) changes.field = after.field
  }
  if (extra.dialogs?.length) changes.dialogs = extra.dialogs
  if (extra.openedTabs?.length) changes.openedTabs = extra.openedTabs
  if (extra.downloads?.length) changes.downloads = extra.downloads

  return Object.keys(changes).length > 0 ? changes : { nothingChanged: true }
}
