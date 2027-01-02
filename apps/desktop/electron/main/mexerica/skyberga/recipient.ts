// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Who a message goes to. The Bot says who it is for, and only the window can say who is open: how
// its title begins, or the heading above where the message is written. A name anywhere else, such as
// in a list of conversations, inside a message or after the first part of the title, proves nothing.
import { BROWSER_APPS } from '../../../mexerica/own-desktop.ts'
import { namesOf } from './beside.ts'
import { FRONT, hasDraft, hasMessage, inFront, PAGE, without } from './draft-places.ts'
import { handsOver } from './form-names.ts'
import { paysNow } from './pay-labels.ts'

import type { AxSnapshot } from './ax-resolver.ts'
import type { Drafts } from './draft-places.ts'
import type { WorkStep } from './work-step.ts'

export { hasBody, hasDraft, inFront, newRequest, NO_DRAFTS } from './draft-places.ts'
export type { Drafts } from './draft-places.ts'

const anyOf = (...words: string[]) => new RegExp(words.join('|'), 'iu')
const TO =
  'to|para|pour|à|a|an|aan|till|til|do|kime|кому|宛先|收件人|收件者|받는 ?사람|ถึง|kepada|đến|إلى|بنام|প্রতি|प्रति'
const NAMES =
  `(?:${TO}|recipients?|destinat(?:[áa]ri[oa]s?|aires?|ari)|empfänger|odbiorc[ay]|` +
  'получател[ьи]|одержувачі?|alıcı(?:lar)?|penerima|người nhận|ผู้รับ)'
/** What only links such words, as in "Destinatários em Para" or "Add recipients". */
const LINKS = '(?:em|en|in|add)'
/** A field whose whole name is who it is for. "Recipient name", in an order, is not one. */
const ADDRESSEE = anyOf(`^(?:${LINKS} )*${NAMES}(?: (?:${LINKS}|${NAMES}))*[\\s:：]*$`)
/** Where a message is addressed, in the languages of the app. A search box is not one. */
const ADDRESS = anyOf(
  `^(?:${TO})[\\s:：]*$`,
  'recipient|destinat|empfänger|odbiorc|получател|одержувач|alıcı|penerima|người nhận|ผู้รับ',
)
const SEARCH = anyOf(
  '\\bsearch\\b|\\bfind\\b|busca|pesquis|procur|recherch|such|cerca|zoek|szuk|поиск|пошук|\\bara\\b|検索|搜索|搜尋|검색',
  'ค้นหา|\\bcari\\b|tìm|खोज|খুঁজ|অনুসন্ধান|تلاش|بحث|\\burl\\b',
)
/** A search word on its own, so that "Bezoekadres" and "Website URL" are fields of a form. */
const SEARCH_WORD = anyOf(
  '(?<![\\p{L}\\p{M}])(?:search|busca|buscar|pesquisa|pesquisar|procurar|recherche|rechercher|suche|' +
    'suchen|durchsuchen|cerca|ricerca|zoek|zoeken|szukaj|wyszukaj|поиск|пошук|ara|cari|tìm|' +
    'खोज|খুঁজুন|অনুসন্ধান|تلاش|بحث|ابحث)(?![\\p{L}\\p{M}])',
  '検索|搜索|搜尋|검색|ค้นหา',
)
/** A field of its own for the text of a message. */
const MESSAGE = /\b(?:message|mensagem|mensaje|reply|resposta|chat)\b/u

export const plain = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/^@/u, '')

export const isBrowser = (text: string) => BROWSER_APPS.some((pattern) => pattern.test(text))

/** Whether this is a window of a browser, where a page and not a program is open. */
export const showsPage = ({ appName, bundleId }: Pick<AxSnapshot, 'appName' | 'bundleId'>) =>
  [appName, bundleId ?? ''].some(isBrowser)

/** Text written here may be about to be sent. What is typed in a search box is not. */
export const isDraft = ({ step, selector }: WorkStep) =>
  step?.action === 'type_text' &&
  selector?.role !== 'AXSearchField' &&
  (selector?.role === 'AXTextArea' || !SEARCH.test(selector?.redactedLabel ?? ''))

/** Whether a field is one of the browser itself, such as its address bar, and not of the page. */
type Own = (step: WorkStep) => boolean

/** A field a form is counted by: of the page, and not a search box. */
export const isField = (step: WorkStep, own?: Own) =>
  step.step?.action === 'type_text' &&
  step.selector?.role !== 'AXSearchField' &&
  (step.selector?.role === 'AXTextArea' ||
    !SEARCH_WORD.test(plain(step.selector?.redactedLabel ?? ''))) &&
  !own?.(step)

const opensPlace = ({ direct }: WorkStep) =>
  /^(?:open_app|switch_app|switch_window|open_url)$/u.test(direct?.action ?? '')

export const addresses = (label: string) => ADDRESS.test(plain(label))

const isAddress = ({ selector }: WorkStep, names = ADDRESS) =>
  selector?.role !== 'AXTextArea' && names.test(plain(selector?.redactedLabel ?? ''))

export const isBody = ({ selector }: WorkStep) =>
  selector?.role === 'AXTextArea' || MESSAGE.test(plain(selector?.redactedLabel ?? ''))

/** A site opened: its form is empty when text was written in it, or where nobody knows. */
function reopened(drafts: Drafts, url: string): Drafts {
  const origin = URL.canParse(url) ? new URL(url).origin : ''
  const { typed } = drafts
  const emptied = !!typed && (!origin || typed.has(origin) || typed.has(''))

  return {
    ...without(drafts, PAGE),
    at: PAGE,
    site: origin,
    opened: origin,
    emptied,
    reopened: !!typed,
  }
}

/** `drafts` after text written in what may be a page. */
function typedOnPage({ typed, site, opened }: Drafts) {
  const sites = [site, opened].filter((origin): origin is string => !!origin)

  return {
    typed: new Set([...(typed ?? []), ...(sites.length ? sites : [''])]),
    emptied: false,
    reopened: false,
  }
}

/** Whether that box still has the cursor: what is written goes to it, also one letter at a time. */
function stillFinding({ finding }: Drafts, { step, direct }: WorkStep) {
  if (direct?.action !== 'keys') return !!finding && step?.action === 'type_text'

  return (
    /^(?:cmd|ctrl)\+f$/u.test(direct.keys) || (!!finding && Array.from(direct.keys).length === 1)
  )
}

/** The drafts after `step`. Going to another app leaves the text there, for when it is back. */
export function afterStep(drafts: Drafts, step: WorkStep): Drafts {
  const finding = stillFinding(drafts, step)
  const { at, seen } = drafts
  const front = step.step?.action === 'type_text' ? drafts.front : undefined
  const before = seen?.get(drafts.front ?? '') ?? []
  // The place this app is in front as: the person may leave it and come back.
  const known = drafts.front &&
    at !== null &&
    !opensPlace(step) && {
      seen: new Map([...(seen ?? []), [drafts.front, [...before.filter((one) => one !== at), at]]]),
    }

  // What is looked for is no draft.
  return { ...(finding ? drafts : draftsAfter(drafts, step)), ...known, front, finding }
}

function draftsAfter(drafts: Drafts, step: WorkStep): Drafts {
  const { direct } = step
  const { at, front, waiting, addressed, written } = drafts
  const mine = (front && drafts.seen?.get(front)) || []
  // With no app named, the text is in the one in front: at the place the steps last gave it.
  const place = at ?? mine.at(-1) ?? (front ? FRONT + front : null)

  if (direct?.action === 'open_app' || direct?.action === 'switch_app')
    return { ...drafts, at: isBrowser(direct.app) ? PAGE : plain(direct.app) }
  if (direct?.action === 'open_url') return reopened(drafts, direct.url)
  if (isDraft(step))
    return {
      ...drafts,
      ...((at === null || at === PAGE) && typedOnPage(drafts)),
      ...(at !== null && !front && { astray: true }),
      waiting: new Set([...waiting, place]),
      addressed: isAddress(step, ADDRESSEE) ? new Set([...addressed, place]) : addressed,
      written: isBody(step) ? new Set([...written, place]) : written,
    }
  if (!step.ends || (direct?.action === 'keys' && step.ends === 'delete'))
    return { ...drafts, opened: undefined }

  return without(drafts, at, null, ...mine)
}

/** A send that went out leaves no message being written. Only one seen sent takes its text along. */
export const afterSend = (drafts: Drafts, step: WorkStep, seen: boolean): Drafts => ({
  ...(seen ? afterStep(drafts, step) : drafts),
  addressed: new Set(),
  written: new Set(),
})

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
    // The question names everyone written there. Any other word makes it a text, as in a note.
    const written = step.args.text
      .split(/[,;\n]/u)
      .map(plain)
      .filter(Boolean)
    const people = written.every((one) => /^[^\s@]+@[^\s@]+$/u.test(one))

    if (isAddress(steps[at]!) && people && written.includes(name)) return true
  }

  return false
}

/**
 * What the Bot calls a form is one when it fills in several fields, a search box not being one. A
 * text alone may be a message. With nothing typed, only a click: a key presses what has the focus.
 */
function fillsForm(steps: readonly WorkStep[], end: number, draft: boolean, own?: Own) {
  const before = steps.slice(0, end)
  const since = before.slice(before.findLastIndex((step) => step.ends || opensPlace(step)) + 1)
  const typed = since.filter(({ step }) => step?.action === 'type_text')
  const fields = new Set(
    typed
      .filter((step) => isField(step, own))
      .map(({ selector }) => plain(selector?.redactedLabel ?? '')),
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
 * sending once there is text, also from the call before: `drafts`. `sight`: what is in front.
 */
export function recipientOf(
  steps: readonly WorkStep[],
  index: number,
  drafts: Drafts,
  sight?: { own?: Own; window: { site?: string | null; bundleId?: string } },
): { name: string | null; form: boolean; pair?: string } | null {
  const next = sending(steps, index)

  if (!next) return null
  const { ends, marked, mark, recipient } = next.step
  const after = steps.slice(0, next.end).reduce(afterStep, drafts)
  const then = sight ? inFront(after, sight.window.bundleId) : after
  // After a site is opened again, a button alone would send its form empty.
  const site = sight?.window.site
  const led = !!then.reopened && !!site && !!then.typed?.has(site)
  const draft = hasDraft(then) || (then.at === PAGE && (!!then.emptied || led))
  // A button that invites, shares or lets someone in goes by who it is for, whatever was typed.
  const calledForm =
    mark?.what === 'form' && !hasMessage(then) && !namesOf(next.step).some(handsOver)
  // What was typed before a purchase is its form, and the question names what is paid.
  const pays = draft && ends === 'send' && namesOf(next.step).some((name) => paysNow(name, false))
  // A key on a button of a page that was read: the question names it.
  const keyed = calledForm && next.step.under !== undefined
  const form = pays || keyed || (calledForm && fillsForm(steps, next.end, draft, sight?.own))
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
