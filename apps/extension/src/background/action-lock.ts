import { careOf } from '../../../desktop/electron/main/mexerica/skyberga/careful-labels'
import { paysNow } from '../../../desktop/electron/main/mexerica/skyberga/pay-labels'
import {
  PAYMENT_DOMAINS,
  PAYMENT_FIELDS,
} from '../../../desktop/electron/main/mexerica/skyberga/payment-surfaces'

import { FIELD_RULES, holdsSecret } from '../shared/sensitive'
import { TOTAL_LABELS, namesTotal } from './pay-total'

import type { TotalSeen } from './pay-total'
import type { BrowserAction } from '../shared/protocol'

export type ActionLock = 'password' | 'vault' | 'payment' | 'unseen'

export type Sending = { what: 'form' | 'message' | 'other'; to: string }

/** `amounts`: every value of money in sight when a payment asked for the person's yes. */
export type FoundLock = {
  kind: ActionLock | 'send'
  amounts: string[]
  /** What the button said: a yes to it covers no other. */
  label: string
  /** What a payment will charge. */
  total?: string
  /** What a send carries, for the countdown that says so. */
  sends?: Sending
  /** What it would do, or for how much, cannot be told: no yes covers it and the person does it. */
  unverified?: boolean
}

export type ActionFacts = {
  url: string
  label: string
  /** The name the page shows next to a field. */
  shown?: string
  /** Typing here is for the person alone: a password, a code or a card. */
  byHand?: boolean
  /** The name shown next to the field says the same. */
  secret?: boolean
  /** The button that Enter in a field presses. */
  sentBy?: string
  link: boolean
  activates: boolean
  /** Inside a frame or component the extension cannot read. */
  unseen: boolean
  passwordForm: boolean
  nestedPassword: boolean
  cardForm: boolean
  /** In a form that also asks for a card. */
  cardBeside?: boolean
  /** Its numbers come in pieces, such as small cents, so an amount read from it may be wrong. */
  pieces?: boolean
  /** The closest text around the button that shows any money: what it charges has to be there. */
  near?: string
  /** A field, where a click only puts the cursor. */
  typed?: boolean
  /** A box of several lines with something written, where Enter may send it. */
  message?: boolean
  /** In a form with something to fill in. */
  form?: boolean
}

/** Shown next to a passport or a product as well as to a card. */
const DATE_WORDS = new Set(['expiration date', 'expiry date', 'validade', 'data de validade'])
/** Buttons that put a hidden secret on the page or in the clipboard, where the Agent reads it. */
const REVEALS =
  /(?<!\p{L})(?:show|reveal|unmask|view|display|copy|toggle|mostrar|mostre|exibir|ver|revelar|copiar|visualizar)(?!\p{L})/iu
const HIDDEN_SECRET =
  /passw|senha|contrase|(?<!palabras? )clave(?! del? (?:produ|art))|secret(?!a?r)|token|(?:api|access|private|recovery)[\s_-]*key|chave (?:de api|privada|secreta|de acesso)|(?<!\p{L})pin(?!\p{L})|(?:recovery|backup)[\s_-]*code|c[oó]digos? de (?:recupera|backup)/iu

/** They speak of a secret and show none: a rule, a count, a way to choose another. */
const ABOUT_SECRETS =
  /pol[ií]ti|policy|usage|(?<!\p{L})uso(?!\p{L})|requisit|require|help|ajuda|ayuda|forgot|esque[cç]|olvid|reset|redefin|restablec|alterar|cambiar|trocar|change/iu

const VAULT_WORDS = ['vault', 'cofre', 'boveda', 'coffre', 'totp', '2fa']

const plain = (value: string) => value.toLowerCase().replace(/\s+/g, ' ').trim()
const words = (value: string) =>
  ` ${plain(value.normalize('NFKD').replace(/\p{Diacritic}/gu, '')).replace(/[^\p{L}\p{N}]+/gu, ' ')} `

const hasWord = (label: string, entries: readonly string[]) =>
  entries.some((entry) => words(label).includes(words(entry)))

function paymentSite(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase()

    return PAYMENT_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`))
  } catch {
    return false
  }
}

/** Page code for the name a page shows next to a field, without what any field in it holds. */
export const SHOWN_NAME = `((el) => {
  const by = (el?.getAttribute?.('aria-labelledby') || '').split(/\\s+/).filter(Boolean).map((id) => document.getElementById(id));
  const said = (label) => {
    const fields = 'input,select,textarea,[contenteditable],style,script';
    if (!label || label.matches(fields)) return '';
    if (!label.querySelector(fields)) return label.innerText ?? '';
    const copy = label.cloneNode(true);
    copy.querySelectorAll(fields).forEach((part) => part.remove());
    return copy.textContent;
  };
  return [...by, ...(el?.labels ?? [])].map(said).join(' ').replace(/\\s+/g, ' ').trim();
})`

/** Page code: whether a form asks for a card in a field other than this one. */
const CARD_BESIDE = `((form, self) => [...(form?.querySelectorAll('input,select') ?? [])].some((el) =>
  el !== self && !el.matches('[type=hidden],[type=checkbox],[type=radio],[type=button],[type=submit],[type=search]') &&
  (/cc-(number|csc)/i.test(el.getAttribute('autocomplete') || '') ||
    [el.getAttribute('name'), el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder'), ${SHOWN_NAME}(el)].some((name) => new RegExp(${JSON.stringify(FIELD_RULES.card)}, 'i').test(name || '')))))`

const secretField = (withShownName: boolean) => `((el) => {
  if (!el?.getAttribute) return false;
  const holdsSecret = ${holdsSecret.toString()};
  const type = (el.getAttribute('type') || '').toLowerCase();
  if (type !== 'password' && type !== 'hidden' && !el.matches('input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=reset]):not([type=image]),textarea,select,[contenteditable="true"]')) return false;
  const form = el.form ?? el.closest('fieldset,section,[role=form],[role=dialog]');
  return holdsSecret({
    type,
    autocomplete: el.getAttribute('autocomplete'),
    name: el.getAttribute('name'),
    id: el.id,
    ariaLabel: el.getAttribute('aria-label'),
    placeholder: el.getAttribute('placeholder'),
    shown: ${withShownName} ? ${SHOWN_NAME}(el).slice(0, 80) : '',
    short: ['tel', 'number'].includes(type) || el.inputMode === 'numeric' || (el.maxLength > 2 && el.maxLength < 9),
    get around() { return (form?.innerText ?? '').slice(0, 2000); },
    get besideCard() { return ${CARD_BESIDE}(form, el); },
  }, ${JSON.stringify(FIELD_RULES)});
})`

/** Page code that tells whether only the person fills a field in: a password, a code or a card. */
export const BY_HAND_FIELD = secretField(false)

/** The same, also by the name shown next to the field. What it holds never leaves the page. */
export const PROTECTED_FIELD = secretField(true)

/** Page code for the element an action would reach. */
export function targetScript({ target }: BrowserAction): string {
  if (!target) return 'document.activeElement'

  return 'ref' in target
    ? `globalThis.__mexericaRefs?.get(${JSON.stringify(target.ref)})`
    : `document.elementFromPoint(${Number(target.x)}, ${Number(target.y)})`
}

/** Describes what an action would reach, before anything is sent to the page. */
export function actionFactsScript(action: BrowserAction): string {
  const target = action.target

  return `(() => {
    let hit = ${targetScript(action)};
    let nested = false;
    let unseen = false;
    let inside = '';
    const point = ${target && 'x' in target ? `{ x: ${Number(target.x)}, y: ${Number(target.y)} }` : 'null'};
    while (hit) {
      const frame = hit.matches('iframe,frame,object,embed');
      let root = hit.shadowRoot;
      if (frame) try { root = hit.contentDocument; } catch { root = null; }
      if (!root) {
        const bare = hit.childElementCount === 0 && hit.matches('div,span,section,article,aside,main,header,footer,nav,p');
        unseen = frame || ((bare || hit.localName.includes('-')) && !hit.innerText?.trim() && !hit.getAttribute('aria-label'));
        break;
      }
      if (point && frame) {
        const box = hit.getBoundingClientRect();
        point.x -= box.left + hit.clientLeft;
        point.y -= box.top + hit.clientTop;
      }
      const inner = point ? root.elementFromPoint(point.x, point.y) : root.activeElement;
      if (!inner || inner === hit) {
        inside = [...root.children].filter((el) => !el.matches('style,script')).map((el) => el.innerText ?? '').join(' ');
        break;
      }
      nested = true;
      hit = inner;
    }
    const control = hit?.closest?.('a[href],button,input,textarea,select,summary,[role="button"],[role="link"],[role="menuitem"],[contenteditable="true"]') ?? hit;
    const form = control?.form ?? control?.closest?.('form');
    const has = (selector) => Boolean(form?.querySelector(selector));
    const typed = control?.matches?.('input:not([type=submit]):not([type=button]):not([type=image]):not([type=reset]),textarea,select,[contenteditable="true"]') ?? false;
    const submitter = 'button:not([type=button]):not([type=reset]),input[type=submit],input[type=image]';
    const submits = Boolean(form) && (typed ? control.tagName === 'INPUT' : control?.matches?.(submitter) ?? false);
    const link = control?.matches?.('a[href]:not([role="button"])') ?? false;
    const textOf = (el) => [el?.getAttribute?.('aria-label'), el?.getAttribute?.('title'), el?.tagName === 'INPUT' ? el.value : el?.innerText].filter((text, at, all) => text && all.findIndex((other) => other?.trim() === text.trim()) === at).join(' ');
    const sentBy = ${action.kind === 'press'} && typed && submits ? [...form.elements].find((el) => el.matches(submitter)) ?? form.querySelector('input[type=image]') : null;
    const label = (typed ? [control.getAttribute('aria-label'), control.getAttribute('placeholder'), textOf(sentBy)].filter(Boolean).join(' ') : [textOf(control), inside].filter(Boolean).join(' ')).slice(0, 300);
    const digits = control && !typed ? [...control.querySelectorAll('*'), control].flatMap((el) => [...el.childNodes]).filter((node) => node.nodeType === 3 && /\\p{Nd}/u.test(node.nodeValue)).length : 0;
    let near = '';
    for (let at = control; at && !near; at = at.parentElement ?? at.getRootNode().host ?? at.ownerDocument.defaultView?.frameElement) {
      if (new RegExp(${JSON.stringify(AMOUNT.source)}, 'u').test(at.innerText ?? '')) near = at.innerText;
    }
    const loosePassword = () => [...(control?.getRootNode?.() ?? document).querySelectorAll('input[type=password]')].some((el) => !el.form && el.getClientRects().length > 0);
    const cardBeside = has('[autocomplete^="cc-"],[name*="cardnumber" i],[name*="card-number" i],[name*="card_number" i],[name*="cvv" i],[name*="cvc" i]') || ${CARD_BESIDE}(form, null);
    const beside = form ? has('input[type=password]') : loosePassword();
    return {
      url: location.href,
      label,
      shown: typed ? ${SHOWN_NAME}(control).slice(0, 300) : '',
      byHand: ${action.kind === 'fill' || action.kind === 'type'} && ${BY_HAND_FIELD}(control),
      secret: ${TYPING_KINDS.has(action.kind)} && !${BY_HAND_FIELD}(control) && ${PROTECTED_FIELD}(control),
      sentBy: textOf(sentBy).slice(0, 300),
      link,
      unseen,
      pieces: digits > 1,
      near,
      activates: nested || !typed || submits || control.type === 'password',
      nestedPassword: nested && control?.type === 'password',
      passwordForm: control?.type === 'password' || (beside && !link && (!typed || submits || (!form && ${action.kind === 'press'}))),
      cardForm: submits && cardBeside,
      cardBeside,
      typed,
      message: typed && !submits && !form?.matches('[role=search]') && !control.closest('[role=search],[role=combobox],[role=searchbox]') && control.matches('textarea,[contenteditable="true"]') && Boolean((control.value ?? control.innerText ?? '').trim()),
      form: has('input:not([type=hidden]):not([type=submit]):not([type=button]),textarea,select'),
    };
  })()`
}

const CURRENCY = String.raw`(?:R\$|US\$|[$€£¥₹₩₽₺₴฿₫₦৳]|zł|\b(?:BRL|USD|EUR|GBP|JPY|INR|PLN|UAH|RUB|IDR|MXN|ARS|Rp|reais|real|d[oó]lar(?:es)?|dollars?|euros?|pesos?|pounds?|libras?|rupees?|rupiah|złotych|рубл\p{L}*|гривень|гривн\p{L}*)(?!\p{L}))`
const NUMBER = String.raw`\p{Nd}(?:[\p{Nd}.,'’\u00a0\u202f]*\p{Nd})?`
/** A number next to a currency, or one with cents. */
export const AMOUNT = new RegExp(
  `${CURRENCY}\\s?${NUMBER}|${NUMBER}\\s?${CURRENCY}|\\p{Nd}[\\p{Nd}.,]*[.,]\\p{Nd}{2}(?![\\p{Nd}.,])`,
  'gu',
)

/** As many times as each one is there, so a total that becomes a price already on the page shows. */
export const amountsIn = (text: string): string[] =>
  (text.match(AMOUNT) ?? []).map((amount) => amount.replace(/\s+/g, ' ')).sort()

const without = (amounts: readonly string[], others: readonly string[]) => {
  const left = [...others]

  return amounts.filter((amount) => {
    const at = left.indexOf(amount)

    if (at >= 0) left.splice(at, 1)

    return at < 0
  })
}

/** What changed since the person saw it, in any language: "R$ 10,00 → R$ 90,00". Empty when nothing did. */
export function changedAmounts(seen: readonly string[], now: readonly string[]): string {
  const gone = without(seen, now)
  const come = without(now, seen)
  const list = (amounts: string[]) => [...new Set(amounts)].slice(0, 3).join(', ') || '—'

  return gone.length || come.length ? `${list(gone)} → ${list(come)}` : ''
}

/** What a page shows about money: all its text, and each place that says the total. */
export type Money = { text: string; totals: TotalSeen[] }

/**
 * Everything a person reads in a page: components and what fields hold included, protected fields not.
 * It runs inside the page, so it cannot use anything from outside itself.
 */
function moneyInSight(protectedNames: string, totalLabels: string[], amount: string): Money {
  if (innerWidth < 2 || innerHeight < 2) return { text: '', totals: [] }
  const isProtected = (el: HTMLInputElement) =>
    ['hidden', 'password'].includes(el.type) ||
    /current-password|new-password|one-time-code|cc-/i.test(el.autocomplete) ||
    [el.name, el.id, el.getAttribute('aria-label'), el.placeholder].some((name) =>
      new RegExp(protectedNames, 'i').test(name ?? ''),
    )
  const inside = (root: ParentNode): HTMLElement[] =>
    [...root.querySelectorAll<HTMLElement>('*')]
      .filter((el) => !el.hasAttribute('data-mexerica-overlay'))
      .flatMap((el) => [el, ...(el.shadowRoot ? inside(el.shadowRoot) : [])])
  const fields = (els: HTMLElement[]) =>
    (els.filter((el) => el.matches('input,textarea')) as HTMLInputElement[])
      .filter((el) => el.getClientRects().length > 0 && !isProtected(el))
      .map((el) => el.value)
  const shown = (el: HTMLElement) =>
    [el.innerText ?? '', ...fields([...el.querySelectorAll<HTMLElement>('*')])].join('\n')
  const all = inside(document)
  const visible = (el: Element) =>
    el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
  const ownText = (el: Element) =>
    [...el.childNodes].map((node) => (node.nodeType === 3 ? node.nodeValue : '')).join(' ')
  const totals = all.flatMap((el): TotalSeen[] => {
    const own = ownText(el)
    const label = own
      .normalize('NFKC')
      .replace(new RegExp(amount, 'gu'), ' ')
      .replace(/[\p{Nd}\p{P}\p{S}\s]+/gu, ' ')
      .trim()
      .toLowerCase()
    const named = totalLabels.includes(label)
    const mentions = totalLabels.some((name) =>
      /[\p{Script=Han}\p{Script=Thai}\p{Script=Hangul}]/u.test(name)
        ? label.includes(name)
        : ` ${label} `.includes(` ${name} `),
    )

    if (!mentions || /(^| )sub total/.test(label) || !visible(el)) return []
    const name = own.trim().toLowerCase()
    // Side by side on the screen, the label and the amount may have nothing between them in the text.
    const besides = (box: HTMLElement) => {
      const text = shown(box)
      const at = /\p{Nd}/u.test(name) ? -1 : text.toLowerCase().indexOf(name)

      return at < 0 ? text : `${text.slice(0, at)}\n${text.slice(at + name.length)}`
    }
    // What comes right after the label is its amount, whatever it says: dots or nothing are no amount.
    const beside = () => {
      if (/\p{Nd}/u.test(name)) return el
      const words = [...el.childNodes]
        .filter((node) => node.nodeType === 3 && node.nodeValue?.trim())
        .at(-1)
      const walker = document.createTreeWalker(el.getRootNode(), 5)

      if (words) walker.currentNode = words
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeType === 3 && /^[\s:]*$/.test(node.nodeValue ?? '')) continue
        if (node.nodeName === 'BR') continue

        return node
      }

      return null
    }
    const next = beside()
    const value = next instanceof HTMLElement ? shown(next) : (next?.nodeValue ?? '')
    const unknown = [{ text: '', named }]

    if (!/\p{Nd}/u.test(value)) return unknown
    let box: HTMLElement = el

    // The nearest thing beside the label is its amount, or it has none: never the price of another line.
    while (!/[\p{L}\p{N}\p{S}]/u.test(besides(box))) {
      const drawn = [...box.querySelectorAll('*')].some((part) => {
        const { width, height } = part.getBoundingClientRect()

        return !part.contains(el) && !part.textContent?.trim() && width > 1 && height > 1
      })
      const after: Element | null = box.nextElementSibling
      const up: HTMLElement | null =
        box.matches('dt') && after?.matches('dd') ? (after as HTMLElement) : box.parentElement

      if (drawn || !up) return unknown
      box = up
    }
    const text = besides(box)
    const parts = [box, ...box.querySelectorAll('*')].filter((part) =>
      /\p{Nd}/u.test(ownText(part)),
    )
    const pieces = parts.reduce(
      (count, part) =>
        count +
        [...part.childNodes].filter(
          (node) => node.nodeType === 3 && /\p{Nd}/u.test(node.nodeValue ?? ''),
        ).length,
      0,
    )

    if (!box.contains(next)) return unknown
    if (!named) return [{ text, named }]

    return [{ text: pieces > 1 || !parts.every(visible) ? '' : text, named }]
  })
  const roots = all.flatMap((el) =>
    el.shadowRoot ? ([...el.shadowRoot.children] as HTMLElement[]) : [],
  )

  return {
    text: [
      document.body?.innerText ?? '',
      ...roots.map((el) => el.innerText ?? ''),
      ...fields(all),
    ].join('\n'),
    totals,
  }
}

const MONEY_ARGS: Parameters<typeof moneyInSight> = [FIELD_RULES.names, TOTAL_LABELS, AMOUNT.source]

export const MONEY_IN_SIGHT = `(${moneyInSight.toString()})(...${JSON.stringify(MONEY_ARGS)})`

const READ_WAIT_MS = 2000

/** Fails when the page does not answer in time. */
async function inTime<T>(read: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error('This page could not be read.')), READ_WAIT_MS)
  })

  return Promise.race([read, late]).finally(() => clearTimeout(timer))
}

/** The money in the frames of a tab, of other sites too. It fails when one cannot be read. */
export async function framesMoney(tabId: number): Promise<Money> {
  const read = await inTime(
    chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      injectImmediately: true,
      func: moneyInSight,
      args: MONEY_ARGS,
    }),
  )
  const frames = read
    .filter(({ frameId }) => frameId !== 0)
    .map(({ result }) => {
      if (typeof result?.text !== 'string')
        throw new Error('A frame of this page could not be read.')

      return result
    })

  return {
    text: frames.map(({ text }) => text).join('\n'),
    totals: frames.flatMap(({ totals }) => totals),
  }
}

export const sameMoney = (seen: Money, now: Money): boolean =>
  !changedAmounts(amountsIn(seen.text), amountsIn(now.text)) &&
  JSON.stringify(seen.totals) === JSON.stringify(now.totals)

type Point = { x: number; y: number } | null
type Reached = {
  /** The frame it is in, still to be looked into, by its place among the frames of the page. */
  frame?: { index: number; point: Point }
  label: string
  link: boolean
  cardForm: boolean
  /** A field, where a click only puts the cursor. */
  field: boolean
  url: string
  text: string
}

/** Runs inside the page, with what only the extension may open: closed components and other sites. */
function reachedAt(point: Point, cardNames: string): Reached {
  let hit = point ? document.elementFromPoint(point.x, point.y) : document.activeElement
  let inside = ''

  while (hit) {
    if (hit.matches('iframe,frame,object,embed')) {
      const box = hit.getBoundingClientRect()
      const within = point && {
        x: point.x - box.left - hit.clientLeft,
        y: point.y - box.top - hit.clientTop,
      }
      const { contentWindow } = hit as HTMLIFrameElement
      let index = 0

      while (index < window.length && window[index] !== contentWindow) index++
      const frame = { index, point: within }

      return {
        frame,
        label: '',
        link: false,
        cardForm: false,
        field: false,
        url: location.href,
        text: '',
      }
    }
    const root = chrome.dom.openOrClosedShadowRoot(hit as HTMLElement)

    if (!root) break
    inside = ([...root.children] as HTMLElement[])
      .filter((el) => !el.matches('style,script'))
      .map((el) => el.innerText ?? '')
      .join(' ')
    const inner = point ? root.elementFromPoint(point.x, point.y) : root.activeElement

    if (!inner || inner === hit) break
    hit = inner
  }
  const control =
    hit?.closest<HTMLElement>(
      'a[href],button,input,textarea,select,summary,[role="button"],[role="link"]',
    ) ?? (hit as HTMLElement | null)
  const form = control?.closest('form')
  const label = [
    control?.getAttribute('aria-label'),
    control?.getAttribute('title'),
    control?.matches('input[type=submit],input[type=button]')
      ? (control as HTMLInputElement).value
      : control?.innerText,
    inside,
  ]

  return {
    label: label.filter(Boolean).join(' ').trim().slice(0, 300),
    link: control?.matches('a[href]:not([role="button"])') ?? false,
    cardForm:
      Boolean(
        form?.querySelector(
          '[autocomplete^="cc-"],[name*="card" i],[name*="cvv" i],[name*="cvc" i]',
        ),
      ) ||
      [...(form?.querySelectorAll('input') ?? [])].some((el) =>
        [el.name, el.id, el.getAttribute('aria-label'), el.placeholder].some((name) =>
          new RegExp(cardNames, 'i').test(name ?? ''),
        ),
      ),
    field:
      control?.matches(
        'input:not([type=submit]):not([type=button]):not([type=image]):not([type=reset]),textarea,select',
      ) ?? false,
    url: location.href,
    text: document.body?.innerText ?? '',
  }
}

/** Runs inside a frame: its place among the frames of its parent, and so on up to the page. */
function framePath(): string {
  const path: number[] = []

  for (let at: Window = window; at !== at.parent; at = at.parent) {
    let index = 0

    // Read one by one: a page of another site lets nothing else of its frames be read.
    while (index < at.parent.length && at.parent[index] !== at) index++
    path.unshift(index)
  }

  return path.join('/')
}

/** What an action reaches in a part of the page the guard cannot read. Null when nobody can tell. */
async function reached(
  tabId: number,
  point: Point,
): Promise<(Reached & { urls: string[] }) | null> {
  const urls: string[] = []
  const paths = await inTime(
    chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      injectImmediately: true,
      func: framePath,
    }),
  )
  const path: number[] = []
  let at = point

  for (;;) {
    const frame = paths.find(({ result }) => result === path.join('/'))

    if (!frame) return null
    const [read] = await inTime(
      chrome.scripting.executeScript({
        target: { tabId, frameIds: [frame.frameId] },
        injectImmediately: true,
        func: reachedAt,
        args: [at, FIELD_RULES.card],
      }),
    )
    const result = read?.result

    if (!result) return null
    urls.push(result.url)
    if (!result.frame) return { ...result, urls }
    path.push(result.frame.index)
    at = result.frame.point
  }
}

/** What is in an unread part of the page, and whether it may pay. Not knowing counts as yes. */
export async function lookUnseen(
  tabId: number,
  point: Point,
  action: BrowserAction,
): Promise<{ pays: boolean; label: string }> {
  const found = await reached(tabId, point).catch(() => null)

  if (!found) return { pays: true, label: '' }
  const { label, link, text, urls } = found
  const typing = found.field && action.kind !== 'press'
  const onPaymentSite = urls.some(paymentSite) && !link && !typing
  // It may have no words of its own, such as an icon: only on a page that is not about paying.
  const says = label
    ? amountsIn(label).length > 0 || paysNow(label, link)
    : paysNow(text, false) || namesTotal(text)

  return { pays: found.cardForm || onPaymentSite || says, label }
}

/** The button is read on its own too: next to the name of a field, its words may not be told. */
const paysBy = ({ label, link, sentBy }: ActionFacts) =>
  paysNow(label, link) || paysNow(sentBy ?? '', false)

/** Whether a protected action is itself the payment, or a button of a payment site that may be. */
export const isPayment = (action: BrowserAction, facts: ActionFacts): boolean => {
  if (TYPING_KINDS.has(action.kind)) return false
  if (paymentSite(facts.url) && !facts.link && (facts.activates || action.kind === 'press'))
    return true

  return facts.activates && (facts.cardForm || paysBy(facts))
}

const POINTER_KINDS = new Set<BrowserAction['kind']>(['click', 'double_click', 'right_click'])
const TYPING_KINDS = new Set<BrowserAction['kind']>(['fill', 'type', 'select'])

/** Enter with Ctrl or Command, which sends in mail and chat pages. */
export const sendsByKeys = ({ kind, key }: BrowserAction): boolean =>
  kind === 'press' &&
  /^(?:.*\+)?(?:control|ctrl|meta|cmd|command)\+(?:.*\+)?(?:enter|return)$/i.test(key ?? '')

/** What an unprotected action sends to someone, or null. The words are the ones Skyberga counts for. */
export function sendingOf(action: BrowserAction, facts: ActionFacts): Sending | null {
  const says = (text: string) => {
    const care = careOf(text.normalize('NFKC').toLowerCase())

    return care.sends && !care.denies && !care.undoes
  }
  const pressed = action.kind === 'press'

  if (!pressed && action.kind !== 'click' && action.kind !== 'double_click') return null
  if (facts.link) return null
  const message = pressed && facts.message === true && ['Enter', undefined].includes(action.key)

  if (!message && !says(facts.typed ? (facts.sentBy ?? '') : facts.label)) return null

  return {
    what: message ? 'message' : facts.form ? 'form' : 'other',
    to: new URL(facts.url).hostname,
  }
}

export function needsFacts(action: BrowserAction): boolean {
  const activatesByKey =
    action.kind === 'press' && ['Enter', 'Space', ' '].includes(action.key ?? 'Enter')

  return POINTER_KINDS.has(action.kind) || TYPING_KINDS.has(action.kind) || activatesByKey
}

/**
 * Passwords, the vault and payments always wait for the person, in every mode. The closed list
 * of places and words comes from the one Skyberga uses (MEP-1220); this adds what only a page can tell.
 */
export function actionLock(action: BrowserAction, facts: ActionFacts): ActionLock | null {
  if (facts.unseen) return 'unseen'
  if (facts.nestedPassword) return 'password'
  const activates = facts.activates && !TYPING_KINDS.has(action.kind)

  if (activates && (facts.cardForm || paysBy(facts))) return 'payment'
  if (activates && facts.passwordForm) return 'password'

  if (paymentSite(facts.url) || hasWord(facts.label, PAYMENT_FIELDS)) return 'payment'
  const shown = facts.shown ?? ''
  const cardWords = PAYMENT_FIELDS.filter((word) => facts.cardBeside || !DATE_WORDS.has(word))

  if (hasWord(shown, cardWords)) return 'payment'
  if (facts.secret && TYPING_KINDS.has(action.kind)) return 'vault'

  const words = `${facts.label} ${shown}`

  const reveals = REVEALS.test(words) && HIDDEN_SECRET.test(words) && !ABOUT_SECRETS.test(words)

  if (POINTER_KINDS.has(action.kind) && reveals) return 'vault'

  return hasWord(words, VAULT_WORDS) ? 'vault' : null
}
