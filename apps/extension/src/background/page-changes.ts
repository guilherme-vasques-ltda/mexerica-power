import { PROTECTED_FIELD, SHOWN_NAME } from './action-lock'
import { parseUrl } from '../shared/protocol'

import type { DownloadReport } from './downloads'
import type { BrowserAction } from '../shared/protocol'

export type PageState = {
  url: string
  title: string
  lines: string[]
  field?: string
  /** The field has a personal number, which stays in the page. */
  personal?: true
  /** What the control acted on says of itself: checked, expanded, where the focus is. */
  control?: string
  /** Whether the page holds what the step asked for; missing when that cannot be read. */
  held?: boolean
}

/** What a step acts on. `sent` is what a field should hold after it. */
export type Watched = { kind: BrowserAction['kind']; ref?: string; sent?: string }

export type PageDialog = { type: string; message: string; answer: 'accept' | 'dismiss' }

export type PageChanges = {
  nothingChanged?: true
  url?: { from: string; to: string }
  title?: { from: string; to: string }
  appeared?: string[]
  disappeared?: string[]
  field?: string
  /** Said of a personal number in place of its value. */
  hiddenField?: 'holds what was sent' | 'holds something else'
  control?: string
  dialogs?: PageDialog[]
  openedTabs?: { tabId: number; url: string }[]
  downloads?: DownloadReport[]
}

/** Page code for a personal number: the Bot may fill it in and sees its name, never what it holds. */
const PERSONAL_NUMBER = `((el) => /cpf|cnpj|\\bssn\\b|social.?security/i.test([el.name, el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder'), ${SHOWN_NAME}(el)].filter(Boolean).join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ')))`
const POINTER_KINDS = new Set<BrowserAction['kind']>(['click', 'double_click', 'right_click'])
export const WRITES_FIELD = new Set<BrowserAction['kind']>(['fill', 'type', 'select'])
const MAX_LINES = 12
const MAX_LINE_LENGTH = 160

/**
 * Whether a field holds the text sent to it. A mask may only add its usual separators to plain
 * letters and digits; `1050` shown as `10,50` or `10.50` is another value. Runs in the page.
 */
export function holdsText(value: string, sent: string, before?: string): boolean {
  const clean = (text: string) =>
    text
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n/g, '\n')
      .toLowerCase()
  const now = clean(value).trimEnd()

  if (before !== undefined) {
    const old = clean(before)
    const added = clean(sent)

    for (let at = 0; at <= old.length; at++) {
      if (now === (old.slice(0, at) + added + old.slice(at)).trimEnd()) return true
    }

    return false
  }
  const text = clean(sent).trimEnd()

  if (now === text) return true

  return (
    /^[\p{L}\p{N}]+$/u.test(text) &&
    /^[(\p{L}\p{N}]/u.test(now) &&
    now.replace(/[\s()/-]|\.(?=\d{3}(?!\d))/g, '') === text
  )
}

/** Types into what is there, instead of putting a value in its place. */
const inserts = ({ kind, ref }: Watched) => kind === 'type' || (kind === 'fill' && !ref)

/**
 * Reads what the page shows now. With `watched`, it also reads what the step acts on; a protected
 * field is compared inside the page and its value never leaves it.
 */
export function pageStateScript(watched?: Watched, moment: 'before' | 'after' = 'before'): string {
  const kind = watched?.kind
  const find = watched?.ref
    ? `globalThis.__mexericaRefs?.get(${JSON.stringify(watched.ref)})`
    : kind && !POINTER_KINDS.has(kind)
      ? moment === 'before'
        ? 'active'
        : 'globalThis.__mexericaActed?.el'
      : 'null'
  const compare =
    watched?.sent === undefined
      ? 'undefined'
      : kind === 'select'
        ? `text === ${JSON.stringify(watched.sent)} || el.selectedOptions?.[0]?.text.trim() === ${JSON.stringify(watched.sent)}`
        : `(${holdsText.toString()})(text, ${JSON.stringify(watched.sent)}${inserts(watched) ? `, globalThis.__mexericaActed?.text ?? ''` : ''})`

  return `(() => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    const el = ${find};
    const pointer = ${Boolean(kind && POINTER_KINDS.has(kind))};
    const text = !el?.isConnected ? undefined : 'value' in el ? String(el.value) : el.isContentEditable ? el.innerText : undefined;
    const writable = text !== undefined && !el.matches('button,input[type=submit],input[type=button],input[type=reset],input[type=image],input[type=checkbox],input[type=radio]');
    ${moment === 'before' ? 'globalThis.__mexericaActed = { el, text };' : ''}
    const state = (() => {
      if (!el?.isConnected) return undefined;
      const box = el.matches('input[type=checkbox],input[type=radio]') ? el : el.querySelector('input[type=checkbox],input[type=radio]');
      const said = ['checked', 'expanded', 'pressed', 'selected'].filter((name) => el.hasAttribute('aria-' + name)).map((name) => name + ': ' + el.getAttribute('aria-' + name));
      if (box) said.push('checked: ' + box.checked);
      if (${kind === 'press'} && active && active !== document.body) said.push('focus: ' + (active.getAttribute('aria-label') || active.getAttribute('placeholder') || active.getAttribute('name') || active.innerText || active.localName).replace(/\\s+/g, ' ').trim().slice(0, 80));
      return said.join(', ') || undefined;
    })();
    const held = ${
      watched && WRITES_FIELD.has(watched.kind)
        ? `writable ? ${compare} : undefined`
        : `pointer && el?.isConnected ? el.matches('input[type=radio]') ? el.checked : writable && active === el : undefined`
    };
    const lines = (document.body?.innerText || '').split('\\n').map((l) => l.replace(/\\s+/g, ' ').trim()).filter(Boolean).slice(0, 2000);
    const personal = !pointer && writable && ${PERSONAL_NUMBER}(el);
    const value = pointer || !writable || personal || ${PROTECTED_FIELD}(el) ? undefined : text;
    return { url: location.href, title: document.title, lines, ...(value === undefined ? {} : { field: value.slice(0, 4000) }), ...(personal ? { personal } : {}), ...(state === undefined ? {} : { control: state }), ...(held === undefined ? {} : { held }) };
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
    if (after.personal && after.held !== undefined)
      changes.hiddenField = after.held ? 'holds what was sent' : 'holds something else'
    if (after.control !== undefined && after.control !== before.control)
      changes.control = after.control
  }
  if (extra.dialogs?.length) changes.dialogs = extra.dialogs
  if (extra.openedTabs?.length) changes.openedTabs = extra.openedTabs
  if (extra.downloads?.length) changes.downloads = extra.downloads

  return Object.keys(changes).length > 0 ? changes : { nothingChanged: true }
}

/** What the page says of a step that went out; `wrong` is a field that holds something else. */
export type StepProof = 'confirmed' | 'changed' | 'wrong' | 'unknown'

export function proofOf(action: BrowserAction, after: PageState, changes: PageChanges): StepProof {
  if (WRITES_FIELD.has(action.kind)) {
    if (after.held !== undefined) return after.held ? 'confirmed' : 'wrong'
    const { url } = changes

    return url && url.from.split('#')[0] !== url.to.split('#')[0] ? 'changed' : 'unknown'
  }
  const asked = action.kind === 'open' || action.kind === 'navigate' ? action.url : undefined

  if (after.held || (asked && parseUrl(asked)?.href === after.url)) return 'confirmed'

  return changes.nothingChanged ? 'unknown' : 'changed'
}
