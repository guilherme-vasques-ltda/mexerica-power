import {
  PAYMENT_DOMAINS,
  PAYMENT_FIELDS,
} from '../../../desktop/electron/main/mexerica/skyberga/payment-surfaces'

import type { BrowserAction } from '../shared/protocol'

export type ActionLock = 'password' | 'vault' | 'payment'

export type ActionFacts = {
  url: string
  label: string
  activates: boolean
  passwordForm: boolean
  cardForm: boolean
}

/** Buttons that finish a purchase, as the whole label or its first words. */
const PAY_LABELS = [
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

function paysNow(label: string): boolean {
  const text = plain(label)

  return (
    PAY_LABELS.some((entry) => text === entry || text.startsWith(`${entry} `)) ||
    PAY_SCRIPTS.some((entry) => text.includes(entry))
  )
}

/** Describes what an action would reach, before anything is sent to the page. */
export function actionFactsScript(action: BrowserAction): string {
  const target = action.target
  const find = !target
    ? 'document.activeElement'
    : 'ref' in target
      ? `globalThis.__mexericaRefs?.get(${JSON.stringify(target.ref)})`
      : `document.elementFromPoint(${Number(target.x)}, ${Number(target.y)})`

  return `(() => {
    const hit = ${find};
    const control = hit?.closest?.('a[href],button,input,textarea,select,summary,[role="button"],[role="link"],[role="menuitem"],[contenteditable="true"]') ?? hit;
    const form = control?.form ?? control?.closest?.('form');
    const has = (selector) => Boolean(form?.querySelector(selector));
    const typed = control?.matches?.('input:not([type=submit]):not([type=button]):not([type=image]):not([type=reset]),textarea,select,[contenteditable="true"]') ?? false;
    const submits = Boolean(form) && (typed ? control.tagName === 'INPUT' : control?.matches?.('button:not([type=button]):not([type=reset]),input[type=submit],input[type=image]') ?? false);
    const label = [control?.getAttribute?.('aria-label'), control?.getAttribute?.('placeholder'), control?.tagName === 'INPUT' && !typed ? control.value : '', typed ? '' : control?.innerText].filter(Boolean).join(' ').slice(0, 300);
    return {
      url: location.href,
      label,
      activates: !typed || submits,
      passwordForm: control?.type === 'password' || (submits && has('input[type=password]')),
      cardForm: submits && has('[autocomplete^="cc-"],[name*="cardnumber" i],[name*="card-number" i],[name*="card_number" i],[name*="cvv" i],[name*="cvc" i]'),
    };
  })()`
}

const POINTER_KINDS = new Set<BrowserAction['kind']>(['click', 'double_click'])
const TYPING_KINDS = new Set<BrowserAction['kind']>(['fill', 'type', 'select'])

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
  const activates = facts.activates && !TYPING_KINDS.has(action.kind)

  if (activates && (facts.cardForm || paysNow(facts.label))) return 'payment'
  if (activates && facts.passwordForm) return 'password'

  if (paymentSite(facts.url) || hasWord(facts.label, PAYMENT_FIELDS)) return 'payment'

  return hasWord(facts.label, VAULT_WORDS) ? 'vault' : null
}
