// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBarDestination } from '../../../../../../packages/skyberga/src/bar.ts'

/** What the bar can show of a target. */
export const forBar = (to: string | null | undefined) => (isBarDestination(to) ? to.trim() : null)

const NUMBER = String.raw`\p{Nd}+(?:[.,\u00a0\u202f]\p{Nd}+)*`
const AMOUNT = new RegExp(
  `(?<![\\p{L}\\p{Nd}])(?:\\p{Lu}{0,3}\\p{Sc}|\\p{Lu}{3})\\s?${NUMBER}|${NUMBER}\\s?(?:\\p{Sc}|\\p{Lu}{3}(?!\\p{L}))`,
  'gu',
)

/** Every amount of money in a text: "R$ 48,00", "USD 20", "9 €". */
export const amountsIn = (text: string): string[] => text.match(AMOUNT) ?? []

/** How much a button says it pays, as in "Pay $50": the question already says that it pays. */
export function amountIn(label: string) {
  const [amount] = amountsIn(label)

  if (amount) return forBar(amount)

  return /\p{Nd}/u.test(label) ? forBar(label.trim().replace(/^\S+\s+/u, '')) : null
}
