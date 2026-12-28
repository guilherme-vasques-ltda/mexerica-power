// The card the person answers in the conversation before a Bot spends their Treg balance. It asks even
// with Full Access, and shows the tool, what is sent, the usual price and the most Treg may hold.
import { AppError } from '@/lib/errors'

import { askChatCardOutcome, defaultAccessCardDeps } from '../../computer-access/access-card'
import { COMMAND_CARD_WAIT_MS } from '../../computer-access/command-approval'
import { stripInvisibleChars } from '../../invisible-chars'
import { savedLanguage } from '../../push-copy'

import { CARD_COPY } from './card-copy'

import type { TregQuote } from './quote'
import type { CardOutcome } from '../../computer-access/access-card'
import type { SupportedLanguage } from '../../error-copy'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export type PaidUse = { quote: TregQuote; input: Record<string, unknown> }
export type PaidCard = (ctx: PreviewToolContext, use: PaidUse) => Promise<CardOutcome>

/** More than a person can read on a card is not approved: the use is refused instead of cut. */
const MAX_INPUT = 2000
const MAX_NAME = 120

const usd = (language: SupportedLanguage, value: number) =>
  new Intl.NumberFormat(language, {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'code',
    maximumFractionDigits: 6,
  }).format(value)

/** The input exactly as it is sent, or a refusal when the card could not show all of it. */
export function shownInput(input: Record<string, unknown>) {
  const text = JSON.stringify(input)

  if (text.length > MAX_INPUT || stripInvisibleChars(text) !== text) {
    throw new AppError(
      400,
      'treg_input_not_shown',
      `Nothing ran: the person must see everything that is sent, so the input takes at most ${String(MAX_INPUT)} characters and no invisible ones. Send less at a time.`,
    )
  }

  return text
}

/** The price, the limit and the tool. The money comes first: a phone shows three lines of it. */
export function priceLine(language: SupportedLanguage, quote: TregQuote) {
  const copy = CARD_COPY[language]
  const clean = stripInvisibleChars(quote.name).replaceAll(/\s+/gu, ' ').trim()
  const name = clean.length > MAX_NAME ? `${clean.slice(0, MAX_NAME)}…` : clean
  const price = quote.price === null ? copy.varies : usd(language, quote.price)

  return [
    copy.price.replace('{price}', () => price),
    copy.limit.replace('{limit}', () => usd(language, quote.limit)),
    copy.question.replace('{tool}', () => (name ? `${name} (${quote.id})` : quote.id)),
  ].join(' · ')
}

/** Everything the person agrees to. */
export const paidLine = (language: SupportedLanguage, { quote, input }: PaidUse) =>
  `${priceLine(language, quote)} · ${CARD_COPY[language].data.replace('{data}', () => shownInput(input))}`

export const askPaidCard: PaidCard = async (ctx, use) => {
  const language = (await savedLanguage(ctx.userId).catch(() => null)) ?? 'en'

  return askChatCardOutcome(
    ctx,
    {
      toolName: 'treg_call',
      line: paidLine(language, use),
      phoneLine: priceLine(language, use.quote),
      deviceId: 'treg',
      access: 'command',
    },
    { ...defaultAccessCardDeps, timeoutMs: COMMAND_CARD_WAIT_MS },
  ).catch(() => 'rejected' as const)
}

/** Resolves only after a yes on the card. */
export async function confirmPaid(ctx: PreviewToolContext, use: PaidUse, card: PaidCard) {
  const outcome = await card(ctx, use)

  if (outcome === 'approved') return
  throw new AppError(
    403,
    'treg_not_approved',
    outcome === 'unanswered'
      ? 'Not run and not charged: nobody answered the approval in time. Tell the person to ask again when they are here, and do not ask again in this turn.'
      : 'Not run and not charged: the person did not approve it in the conversation.',
  )
}
