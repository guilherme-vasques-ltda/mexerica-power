import {
  PAYMENT_DOMAINS,
  PAYMENT_FIELDS,
} from '../../../desktop/electron/main/mexerica/skyberga/payment-surfaces'

import type { BrowserAction } from '../shared/protocol'

const PROTECTED_NAMES = String.raw`(pass(word|wd)?|senha|contrase|clave|secret|token|otp|2fa|cvv|cvc|card|pin\b)`

export type ActionLock = 'password' | 'vault' | 'payment' | 'unseen'

/** `amounts`: every value of money in sight when a payment asked for the person's yes. */
export type FoundLock = {
  kind: ActionLock
  amounts: string[]
  /** What it would do, or for how much, cannot be told: no yes covers it and the person does it. */
  unverified?: boolean
}

export type ActionFacts = {
  url: string
  label: string
  link: boolean
  activates: boolean
  /** Inside a frame or component the extension cannot read. */
  unseen: boolean
  passwordForm: boolean
  nestedPassword: boolean
  cardForm: boolean
}

/** Words that finish a purchase, anywhere in a button or at the start of a link. */
const PAY_LABELS = [
  'make payment',
  'submit payment',
  'submit order',
  'order now',
  'book now',
  'send money',
  'transfer money',
  'enviar pix',
  'fazer pix',
  'enviar dinheiro',
  'enviar dinero',
  'reservar agora',
  'reservar ahora',
  'pay',
  'buy now',
  'place order',
  'place your order',
  'complete purchase',
  'complete order',
  'confirm payment',
  'subscribe now',
  'pagar',
  'comprar agora',
  'comprar ahora',
  'finalizar compra',
  'finalizar pedido',
  'fazer pedido',
  'fechar pedido',
  'confirmar pagamento',
  'confirmar pago',
  'confirmar compra',
  'realizar pedido',
  'payer',
  'acheter maintenant',
  'passer la commande',
  'bayar',
  'beli sekarang',
  'paga',
  'acquista ora',
  'effettua ordine',
  'jetzt kaufen',
  'jetzt bezahlen',
  'bezahlen',
  'kostenpflichtig bestellen',
  'zahlungspflichtig bestellen',
  'zapłać',
  'kup teraz',
  'kupuję i płacę',
  'оплатить',
  'купить сейчас',
  'оформить заказ',
  'оплатити',
  'купити зараз',
  'оформити замовлення',
  'भुगतान करें',
  'अभी खरीदें',
  'পেমেন্ট করুন',
  'এখনই কিনুন',
  'ادائیگی کریں',
  'ابھی خریدیں',
]
/** Pay words joined to another one, also looked for anywhere in a link. */
const PAY_JOINED = ['and pay', 'e pagar', 'y pagar', 'et payer', 'e paga', 'und bezahlen']
/** Words too common to look for inside a longer label. */
const PAY_WHOLE = [
  'buy',
  'transfer',
  'comprar',
  'transferir',
  'acheter',
  'virer',
  'acquista',
  'trasferisci',
  'kaufen',
  'überweisen',
  'kup',
  'купить',
  'перевести',
  'купити',
  'переказати',
  'beli',
  'खरीदें',
  'কিনুন',
  'خریدیں',
]
const PAY_SCRIPTS = [
  '支払う',
  '今すぐ買う',
  '注文を確定',
  '결제하기',
  '바로 구매',
  'ชำระเงิน',
  'ซื้อเลย',
  'สั่งซื้อ',
  '立即支付',
  '立即付款',
  '立即购买',
  '提交订单',
  '立即購買',
  '確認付款',
  '提交訂單',
]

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

function paysNow(label: string, link: boolean): boolean {
  const text = words(label)
  const withoutAmount = words(label.replace(/r\$|\p{N}/giu, ' '))

  return (
    PAY_LABELS.some((entry) =>
      link ? text.startsWith(words(entry)) : text.includes(words(entry)),
    ) ||
    PAY_JOINED.some((entry) => text.includes(words(entry))) ||
    PAY_WHOLE.some((entry) => withoutAmount === words(entry)) ||
    PAY_SCRIPTS.some((entry) => plain(label).includes(entry))
  )
}

/** Page code that tells whether an element is a password, code or card field. */
export const PROTECTED_FIELD = `((el) => {
  if (!el?.getAttribute) return false;
  if ((el.getAttribute('type') || '').toLowerCase() === 'password') return true;
  if (/current-password|new-password|one-time-code|cc-/.test((el.getAttribute('autocomplete') || '').toLowerCase())) return true;
  const meta = [el.getAttribute('name'), el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder')].filter(Boolean).join(' ');
  return /${PROTECTED_NAMES}/i.test(meta);
})`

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
    const textOf = (el) => [el?.getAttribute?.('aria-label'), el?.getAttribute?.('title'), el?.tagName === 'INPUT' ? el.value : el?.innerText].filter(Boolean).join(' ');
    const sentBy = ${action.kind === 'press'} && typed && submits ? [...form.elements].find((el) => el.matches(submitter)) ?? form.querySelector('input[type=image]') : null;
    const label = (typed ? [control.getAttribute('aria-label'), control.getAttribute('placeholder'), textOf(sentBy)].filter(Boolean).join(' ') : [textOf(control), inside].filter(Boolean).join(' ')).slice(0, 300);
    const loosePassword = () => [...(control?.getRootNode?.() ?? document).querySelectorAll('input[type=password]')].some((el) => !el.form && el.getClientRects().length > 0);
    const beside = form ? has('input[type=password]') : loosePassword();
    return {
      url: location.href,
      label,
      link,
      unseen,
      activates: nested || !typed || submits || control.type === 'password',
      nestedPassword: nested && control?.type === 'password',
      passwordForm: control?.type === 'password' || (beside && !link && (!typed || submits || (!form && ${action.kind === 'press'}))),
      cardForm: submits && has('[autocomplete^="cc-"],[name*="cardnumber" i],[name*="card-number" i],[name*="card_number" i],[name*="cvv" i],[name*="cvc" i]'),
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

/**
 * Everything a person reads in a page: components and what fields hold included, protected fields not.
 * It runs inside the page, so it cannot use anything from outside itself.
 */
function textInSight(protectedNames: string): string {
  if (innerWidth < 2 || innerHeight < 2) return ''
  const isProtected = (el: HTMLInputElement) =>
    ['hidden', 'password'].includes(el.type) ||
    /current-password|new-password|one-time-code|cc-/i.test(el.autocomplete) ||
    new RegExp(protectedNames, 'i').test(
      [el.name, el.id, el.getAttribute('aria-label'), el.placeholder].join(' '),
    )
  const read = (root: ParentNode): string[] =>
    [...root.querySelectorAll<HTMLElement>('*')].flatMap((el) => {
      if (el.hasAttribute('data-mexerica-overlay')) return []
      if (el.matches('input,textarea')) {
        const field = el as HTMLInputElement

        return field.getClientRects().length > 0 && !isProtected(field) ? [field.value] : []
      }
      if (!el.shadowRoot) return []
      const children = [...el.shadowRoot.children] as HTMLElement[]

      return [...children.map((child) => child.innerText ?? ''), ...read(el.shadowRoot)]
    })

  return [document.body?.innerText ?? '', ...read(document)].join('\n')
}

export const TEXT_IN_SIGHT = `(${textInSight.toString()})(${JSON.stringify(PROTECTED_NAMES)})`

const FRAMES_WAIT_MS = 2000

/** The text of the frames of a tab, of other sites too. It fails when they cannot be read in time. */
export async function framesText(tabId: number): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(
      () => fail(new Error('The frames of this page could not be read.')),
      FRAMES_WAIT_MS,
    )
  })
  const read = chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    injectImmediately: true,
    func: textInSight,
    args: [PROTECTED_NAMES],
  })

  try {
    const frames = await Promise.race([read, late])

    return frames
      .filter(({ frameId }) => frameId !== 0)
      .map(({ result }) => {
        if (typeof result !== 'string') throw new Error('A frame of this page could not be read.')

        return result
      })
      .join('\n')
  } finally {
    clearTimeout(timer)
  }
}

const POINTER_KINDS = new Set<BrowserAction['kind']>(['click', 'double_click', 'right_click'])
const TYPING_KINDS = new Set<BrowserAction['kind']>(['fill', 'type', 'select'])

export const isTyping = ({ kind }: BrowserAction): boolean => TYPING_KINDS.has(kind)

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

  if (activates && (facts.cardForm || paysNow(facts.label, facts.link))) return 'payment'
  if (activates && facts.passwordForm) return 'password'

  if (paymentSite(facts.url) || hasWord(facts.label, PAYMENT_FIELDS)) return 'payment'

  return hasWord(facts.label, VAULT_WORDS) ? 'vault' : null
}
