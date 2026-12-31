// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Who a message goes to. The Bot says who it is for, and only the window can say who is open: how
// its title begins, or the heading above where the message is written. A name anywhere else, such as
// in a list of conversations, inside a message or after the first part of the title, proves nothing.
import { BROWSER_APPS } from '../../../mexerica/own-desktop.ts'

import type { AxSnapshot } from './ax-resolver.ts'
import type { WorkStep } from './work-step.ts'

const FIELDS = new Set(['AXTextField', 'AXTextArea', 'AXComboBox', 'AXSearchField'])
/** One item among others, or something to press. */
const ITEMS = new Set([
  'AXButton',
  'AXCell',
  'AXLink',
  'AXList',
  'AXOutline',
  'AXRow',
  'AXTable',
  ...FIELDS,
])
const anyOf = (...words: string[]) => new RegExp(words.join('|'), 'iu')
/** Where a message is addressed, in the languages of the app. A search box is not one. */
const ADDRESS = anyOf(
  '^(?:to|para|pour|à|a|an|aan|till|til|do|kime|кому|宛先|收件人|收件者|받는 ?사람|ถึง|kepada|đến|إلى|بنام|প্রতি|प्रति)[\\s:：]*$',
  'recipient|destinat|empfänger|odbiorc|получател|одержувач|alıcı|penerima|người nhận|ผู้รับ',
)
const SEARCH = anyOf(
  '\\bsearch\\b|busca|pesquis|procur|recherch|such|cerca|zoek|szuk|поиск|пошук|\\bara\\b|検索|搜索|搜尋|검색',
  'ค้นหา|\\bcari\\b|tìm|खोज|খুঁজ|অনুসন্ধান|تلاش|بحث|\\burl\\b',
)
/** A field of its own for the text of a message. */
const MESSAGE = /\b(?:message|mensagem|mensaje|reply|resposta|chat)\b/u
// A comma or "&" joins people of a group, so it never splits a name from another.
const BETWEEN = / [-–—·•/] |\||: /u

const plain = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/^@/u, '')

const isBrowser = (text: string) => BROWSER_APPS.some((pattern) => pattern.test(text))

/** Whether this is a window of a browser, where a page and not a program is open. */
export const showsPage = ({ appName, bundleId }: Pick<AxSnapshot, 'appName' | 'bundleId'>) =>
  [appName, bundleId ?? ''].some(isBrowser)

/** What the title says is open, or nothing when it only names the program or the site. */
function titleNames(snapshot: AxSnapshot): string[] {
  const app = plain(snapshot.appName)
  const title = snapshot.windowTitle
    .replace(/\s+/gu, ' ')
    .replace(/^\(\d+\+?\)\s*/u, '')
    .replace(/ \(DM\)(?= [-–—]|$)/iu, '')
  // A count of unread messages names nobody.
  const parts = title
    .split(BETWEEN)
    .map(plain)
    .filter((part) => part && !/^\p{Nd}+\+?$/u.test(part))
  const page = showsPage(snapshot)
  const end = page ? parts.findIndex(isBrowser) : -1
  const own = end < 0 ? parts : parts.slice(0, end)
  const [first] = own

  if (!first || first === app || (page && own.length < 2)) return []

  return page ? [first] : [first, plain(title)]
}

/**
 * Among several headings, as the name of the site and the one of the conversation, the one that the
 * place to write says too: "Message Ana". Its label is left out, as it may be what is typed there.
 */
function addressed(snapshot: AxSnapshot, headings: ReadonlySet<string>): string[] {
  const [site, name] = headings

  if (!showsPage(snapshot) || headings.size !== 2 || !name || site !== plain(snapshot.windowTitle))
    return []
  const fields = snapshot.nodes.filter(({ role }) => role === 'AXTextArea')
  const field = fields[0]

  if (fields.length !== 1 || !field || field.enabled === false) return []
  const places = [field.title, field.description].filter(Boolean)
  const addresses = /^(?:write to|message|escreva para|mensagem para|escribe a|mensaje para) (.+)$/u

  return places.length &&
    places.every((place) => plain(addresses.exec(plain(place!))?.[1] ?? '') === name)
    ? [name]
    : []
}

/** The names this window gives to what is open in it. Two answers that do not agree give none. */
export function openNames(snapshot: AxSnapshot): string[] {
  const { appName, nodes } = snapshot
  const byIndex = new Map(nodes.map((node) => [node.index, node]))
  const isItem = (parent: number | null) => {
    for (let at = parent, depth = 0; at !== null && depth < 64; depth++) {
      const node = byIndex.get(at)

      if (!node) return false
      if (ITEMS.has(node.role)) return true
      at = node.parent_index
    }

    return false
  }
  const composer = nodes.findLastIndex(({ role }) => FIELDS.has(role))
  const headings = new Set(
    nodes
      .slice(0, Math.max(composer, 0))
      .filter(({ role, parent_index }) => role === 'AXHeading' && !isItem(parent_index))
      .map(({ label, title, description }) => plain(label || title || description || ''))
      .filter((name) => name && name !== plain(appName)),
  )
  const titled = titleNames(snapshot)

  if (!titled.length) return headings.size === 1 ? [...headings] : addressed(snapshot, headings)

  return headings.size === 0 || titled.some((name) => headings.has(name)) ? titled : []
}

/** Text written here may be about to be sent. What is typed in a search box is not. */
export const isDraft = ({ step, selector }: WorkStep) =>
  step?.action === 'type_text' &&
  selector?.role !== 'AXSearchField' &&
  (selector?.role === 'AXTextArea' || !SEARCH.test(selector?.redactedLabel ?? ''))

type Places = ReadonlySet<string | null>
/**
 * Where the steps are, and the places left with text that was not sent. Among those, `addressed` has
 * where it was written who a text is for, and `written` where the text of a message was. `typed`:
 * text was written in what may be a page. `emptied`: a site was opened after that.
 */
export type Drafts = {
  at: string | null
  waiting: Places
  addressed: Places
  written: Places
  typed?: boolean
  emptied?: boolean
}
export const NO_DRAFTS: Drafts = {
  at: null,
  waiting: new Set(),
  addressed: new Set(),
  written: new Set(),
}
/** What a new request of the person starts with: the drafts, not what was done to a page. */
export const newRequest = (drafts: Drafts): Drafts => ({ ...drafts, typed: false, emptied: false })
/** A page just opened. Its name cannot be mixed up with one of an app. */
const PAGE = 'url:'

const opensPlace = ({ direct }: WorkStep) =>
  direct?.action === 'open_app' || direct?.action === 'switch_app' || direct?.action === 'open_url'

const isAddress = ({ selector }: WorkStep) =>
  selector?.role !== 'AXTextArea' && ADDRESS.test(selector?.redactedLabel ?? '')

const isBody = ({ selector }: WorkStep) =>
  selector?.role === 'AXTextArea' || MESSAGE.test(plain(selector?.redactedLabel ?? ''))

/** `drafts` with nothing left in the places of `gone`. */
function without(drafts: Drafts, ...gone: (string | null)[]): Drafts {
  const left = (places: Places) => new Set([...places].filter((place) => !gone.includes(place)))
  const { waiting, addressed, written } = drafts

  return { ...drafts, waiting: left(waiting), addressed: left(addressed), written: left(written) }
}

/** The drafts after `step`. Going to another app leaves the text there, for when it is back. */
export function afterStep(drafts: Drafts, step: WorkStep): Drafts {
  const { direct } = step
  const { at, waiting, addressed, written, typed } = drafts

  if (direct?.action === 'open_app' || direct?.action === 'switch_app')
    return { ...drafts, at: isBrowser(direct.app) ? PAGE : plain(direct.app) }
  if (direct?.action === 'open_url') return { ...without(drafts, PAGE), at: PAGE, emptied: typed }
  if (isDraft(step))
    return {
      ...drafts,
      ...((at === null || at === PAGE) && { typed: true, emptied: false }),
      waiting: new Set([...waiting, at]),
      addressed: isAddress(step) ? new Set([...addressed, at]) : addressed,
      written: isBody(step) ? new Set([...written, at]) : written,
    }
  if (!step.ends || (direct?.action === 'keys' && step.ends === 'delete')) return drafts

  return without(drafts, at, null)
}

/** One written before any app was named may be in any of them. */
const here = (places: Places, at: string | null) =>
  places.has(at) || (at !== PAGE && places.has(null))

/** Whether there is text to send here. */
export const hasDraft = ({ at, waiting }: Drafts) => here(waiting, at)

/** Who it is for and the text are both written: a message, whatever it is called. */
const hasMessage = ({ at, addressed, written }: Drafts) => here(addressed, at) && here(written, at)

/** What the steps from `index` on send, up to the first one that is not typing. */
function sending(steps: readonly WorkStep[], index: number) {
  const end = steps.findIndex((step, at) => at >= index && step.step?.action !== 'type_text')
  const step = steps[end]

  return step?.ends ? { step, end } : null
}

/** In a message being composed, the steps themselves write who it is for. */
function writesRecipient(steps: readonly WorkStep[], end: number, name: string) {
  const parts = name.split('@')
  const [user, domain] = parts

  if (
    !user ||
    !domain ||
    parts.length !== 2 ||
    /\s/u.test(name) ||
    !domain.includes('.') ||
    domain.startsWith('.') ||
    domain.endsWith('.')
  )
    return false
  for (let at = end - 1; at >= 0; at--) {
    const { step } = steps[at]!

    if (step?.action !== 'type_text') return false
    if (isAddress(steps[at]!) && plain(step.args.text) === name) return true
  }

  return false
}

/**
 * What the Bot calls a form is one when it fills in several fields, a search box not being one. A
 * text alone may be a message. With nothing typed, only a click: a key presses what has the focus.
 */
function fillsForm(steps: readonly WorkStep[], end: number, draft: boolean) {
  const before = steps.slice(0, end)
  const since = before.slice(before.findLastIndex((step) => step.ends || opensPlace(step)) + 1)
  const typed = since.filter(({ step }) => step?.action === 'type_text')
  const fields = new Set(
    typed.filter(isDraft).map(({ selector }) => plain(selector?.redactedLabel ?? '')),
  )

  return fields.size > 1 || (typed.length === 0 && !draft && steps[end]?.direct?.action !== 'keys')
}

export function formPair(field: string, button: string) {
  const action = plain(button)
  const label = plain(field)

  if (!/^(?:save|open|create|guardar|salvar|abrir|criar|crear)$/u.test(action)) return
  if (!label || MESSAGE.test(label)) return

  return JSON.stringify([label, action])
}

/**
 * The name the window has to show before the step at `index` types or sends: null when it needs
 * none. Its `name` is null when a message says nothing of who it is for. `form`: a page needs no
 * name, and a program still does. A button only known by its name, such as Reply or Share, counts as
 * sending once there is text, also from the call before: `drafts`.
 */
export function recipientOf(
  steps: readonly WorkStep[],
  index: number,
  drafts: Drafts,
): { name: string | null; form: boolean; pair?: string } | null {
  const next = sending(steps, index)

  if (!next) return null
  const { ends, marked, mark, recipient } = next.step
  const then = steps.slice(0, next.end).reduce(afterStep, drafts)
  // After a site is opened again, a button alone would send its form empty.
  const draft = hasDraft(then) || (then.at === PAGE && !!then.emptied)
  const calledForm = mark?.what === 'form' && !hasMessage(then)
  const form = calledForm && fillsForm(steps, next.end, draft)
  const field = steps[next.end - 1]

  if (
    !form &&
    calledForm &&
    !recipient &&
    ends === 'send' &&
    field?.step?.action === 'type_text' &&
    field.selector?.role === 'AXTextField' &&
    next.step.step?.action === 'click' &&
    next.step.selector?.role === 'AXButton'
  ) {
    const pair = formPair(field.selector.redactedLabel, next.step.selector.redactedLabel)

    if (pair) return { name: null, form: true, pair }
  }

  if (recipient === null)
    return ends === 'send' && (marked || form || draft) ? { name: null, form } : null
  const name = plain(recipient)

  return writesRecipient(steps, next.end, name) ? null : { name, form }
}
