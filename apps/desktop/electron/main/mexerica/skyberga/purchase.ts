// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What happens at the fixed lock. A password and the Vault are always the person's. A button that
// pays asks first, and only when the person asked to pay or pointed at it themselves: "click there".
// In any other request the Bot got there alone, and it is left to the person with no question. One
// request pays once.
import { aimKey } from './aim.ts'
import { books, finishes } from './booking-labels.ts'
import { careOf } from './careful-labels.ts'
import { paysNow } from './pay-labels.ts'
import { goesOn, pointsAt } from './pointing-words.ts'
import { amountIn, forBar } from './amount.ts'
import type { SessionDependencies } from './session-controller.ts'
import type { SkybergaHold } from './hold.ts'

const word = (list: string) => `(?<!\\p{L})(?:${list})`
/** To look at an order is not to place one: "open the order details", "vê a minha compra". */
const LOOKS = new RegExp(
  word(
    'open|show|see|find|check|track|read|abr[aei]|mostr|ve[rj]|vê|ach|procur|consult|busc|muestr|' +
      'montr|voir|ouvr|apri|zeig|öffne|suche|znajdź|pokaż|otwórz|откр|покаж|найди|відкр|знайди|buka|lihat|cari',
  ),
  'u',
)
const DOES = new RegExp(
  word(
    'make|place|complete|finish|confirm|do|faz|faç|finaliz|conclu|fech|realiz|ha[zc]|termin|fai|mach',
  ),
  'u',
)
const ORDER = new RegExp(
  word(
    'the|my|your|this|that|last|an?|o|as?|os|minhas?|meus?|suas?|[úu]ltimas?|las?|mis?|tus?|esta|ma|mes|' +
      'il|mia|die|meine',
  ) + '\\s+(?:order|purchase|checkout|transfer|compra|commande|bestell)\\p{L}*',
  'gu',
)

export function createPurchase(
  session: () => string | undefined,
  hold: () => Pick<SkybergaHold, 'wait' | 'takeChange'>,
) {
  type Request = { sessionId: string; text: string; pointed: boolean }
  let request: Request | null = null
  /** The one the step going out now is paying for. */
  let paying: Request | null = null
  /** They said no to paying for it: going on with the request does not bring the question back. */
  let declined = false
  const said = (request: string) => {
    const text = request.normalize('NFKC').toLowerCase()

    return careOf(LOOKS.test(text) && !DOES.test(text) ? text.replace(ORDER, ' ') : text)
  }
  const wanted = (text: string) => said(text).pays && !said(text).denies
  /** They asked to pay, or to press whatever they point at. */
  const offered = ({ text, pointed }: Request) => pointed || wanted(text) || pointsAt(text)
  const atLock: NonNullable<SessionDependencies['atLock']> = async (
    lock,
    { action, grant, target },
    signal,
    agreed,
    aim,
  ) => {
    const asked = request

    if (lock !== 'payment' || asked?.sessionId !== grant.sessionId) return 'left'

    // Filling in the form of a purchase pays nothing yet, and is done only for who asked for one.
    if (action !== 'click') return wanted(asked.text) ? 'go' : 'left'
    if (!offered(asked)) return 'left'
    const name = aim?.name ?? target.semantic.redactedLabel
    // On a page of payments, a yes to send is enough for a button that says nothing of paying.
    const answered =
      aimKey(aim) === (agreed?.aim ?? null) &&
      (agreed?.kind === 'pay' ||
        (agreed?.kind === 'send' && wanted(asked.text) && !paysNow(name, false) && !books(name)))

    if (agreed && agreed.aim !== null && agreed.aim !== aimKey(aim)) return 'changed'
    // How much it is may be in the part of the page that was not read.
    if (agreed && aim?.cut) return 'changed'
    if (!answered) {
      const held = await hold().wait(
        grant,
        { kind: 'pay', what: 'form', to: amountIn(name) ?? forBar(aim?.beside) },
        signal,
      )

      if (held === 'cancelled') declined = true
      if (!held || typeof held === 'string') return 'cancelled'
    }
    // Another request, or this one already paid, while it was asked.
    if (request !== asked || signal.aborted) return 'cancelled'
    // "Continue" may only lead to the button that pays, which asks for itself.
    if (!paysNow(name, false) && finishes(name)) return 'go'
    // A click that came alone is never tried again.
    paying = agreed ? request : null
    request = null

    return 'go'
  }

  return {
    atLock,
    /** The answer to the question of a payment was no. */
    declined: () => {
      declined = true
    },
    mayPay: () => request !== null && request.sessionId === session() && offered(request),
    /** A step is over. One that surely never went out paid nothing, and may be tried again. */
    settled: (sent: boolean) => {
      if (!sent && paying?.sessionId === session()) request ??= paying
      paying = null
    },
    /** The app goes on by itself: nothing asked before is a reason to pay. */
    forget(this: void) {
      request = null
      paying = null
    },
    /**
     * What the person themselves wrote or said, never what a screen or a Bot says. `pointed` when
     * they chose the button itself, as by its number.
     */
    asked(text: string, pointed = false) {
      const sessionId = session()

      // "Only 30" said to the question is still about that payment.
      if (hold().takeChange() === 'pay' && request?.sessionId === sessionId) return
      // "Go on" is still about the purchase they asked for, when it was not paid yet.
      const open = !declined && request?.sessionId === sessionId && wanted(request?.text ?? '')

      if (open && goesOn(text)) return
      declined = false
      paying = null
      request = sessionId ? { sessionId, text, pointed } : null
    },
  }
}
