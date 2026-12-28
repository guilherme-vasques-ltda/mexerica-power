import { z } from 'zod'

import { MAX_TITLE_LENGTH } from '../limits.mjs'
import { escapeMarkdown, plainLineSchema } from '../plain-text.mjs'

const title = plainLineSchema(MAX_TITLE_LENGTH)
const heading = plainLineSchema(48)
const task = z.object({ label: plainLineSchema(100), owner: heading.optional() }).strict()
const column = z.object({ label: heading, tasks: z.array(task).max(20) }).strict()

const named = (text) => `**${escapeMarkdown(text)}**`
const draft = { version: 1, generatedFallbackOnly: true }

/** Local planning drafts. The Bot supplies the starting values, never actions or formulas. */
export const taskBoardBlockSpec = Object.freeze({
  ...draft,
  type: 'task-board',
  schema: z
    .object({ title, columns: z.array(column).min(2).max(4) })
    .strict()
    .refine(
      ({ columns }) => {
        const count = columns.reduce((n, lane) => n + lane.tasks.length, 0)
        return (
          count > 0 &&
          count <= 20 &&
          new Set(columns.map((lane) => lane.label)).size === columns.length
        )
      },
      { message: 'Use unique stage names and 1–20 tasks in total.' },
    )
    .describe(
      'task-board: a draft with distinct stages and up to 20 tasks total. Empty stages are allowed.',
    ),
  toMarkdown({ props }) {
    const lanes = props.columns.map(({ label, tasks }) => {
      const rows = tasks.map(
        (item) =>
          `- ${escapeMarkdown(item.label)}${item.owner ? ' · ' + escapeMarkdown(item.owner) : ''}`,
      )
      return [named(label), ...rows].join('\n')
    })
    return [named(props.title), ...lanes].join('\n\n')
  },
})

const place = z
  .object({
    label: heading,
    symbol: z
      .enum([
        'store',
        'fruit',
        'bread',
        'flowers',
        'coffee',
        'dairy',
        'honey',
        'seat',
        'tree',
        'door',
      ])
      .optional(),
  })
  .strict()

export const layoutPlanBlockSpec = Object.freeze({
  ...draft,
  type: 'layout-plan',
  schema: z
    .object({
      title,
      columns: z.number().int().min(2).max(4),
      places: z.array(place).min(2).max(12).describe('Positions in reading order, row by row.'),
    })
    .strict()
    .refine(({ columns, places }) => columns <= places.length, {
      message: 'Give at least one full row of places.',
    })
    .describe('layout-plan: a draft grid of seats, rooms or stalls. People can swap any two.'),
  toMarkdown({ props }) {
    const rows = props.places.map(({ label }, i) => `${i + 1}. ${escapeMarkdown(label)}`)
    return `${named(props.title)}\n\n${rows.join('\n')}`
  },
})

const priceDigits = (currency) =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
    .maximumFractionDigits

/** Round the number of units up once. Multiply prices in the smallest currency unit. */
export function calculateEstimate({ quantity, perUnit, extraPercent, unitPrice, currency }) {
  const units = Math.ceil((quantity * (100 + extraPercent)) / (100 * perUnit))
  const scale = 10 ** priceDigits(currency)
  return { units, total: (units * Math.round(unitPrice * scale)) / scale }
}

export const quantityEstimateBlockSpec = Object.freeze({
  ...draft,
  type: 'quantity-estimate',
  schema: z
    .object({
      title,
      quantityLabel: heading.describe('What is being counted, e.g. Expected visitors.'),
      groupLabel: heading.describe('How many share one unit, e.g. Visitors per guide.'),
      extraLabel: heading.describe('Extra units as a percentage, e.g. Reserve.'),
      resultLabel: heading.describe('What to buy or produce, e.g. Printed guides.'),
      quantity: z.number().int().min(1).max(100000),
      perUnit: z.number().int().min(1).max(100),
      extraPercent: z.number().int().min(0).max(100),
      unitPrice: z
        .number()
        .positive()
        .max(1000000)
        .describe('Known price of one unit in major currency units. Never guess.'),
      currency: z
        .string()
        .regex(/^[A-Z]{3}$/)
        .describe('Three-letter ISO currency code, such as BRL.'),
    })
    .strict()
    .refine(
      ({ currency, unitPrice }) => {
        if (!/^[A-Z]{3}$/.test(currency)) return false
        return Number(unitPrice.toFixed(priceDigits(currency))) === unitPrice
      },
      { message: 'Use the decimal precision of the currency for the unit price.' },
    )
    .describe(
      'quantity-estimate: a local calculator for whole units plus a reserve. Provide all labels in the person’s language.',
    ),
  toMarkdown({ props }) {
    const { units, total } = calculateEstimate(props)
    return [
      named(props.title),
      `- ${escapeMarkdown(props.quantityLabel)}: ${props.quantity}`,
      `- ${escapeMarkdown(props.groupLabel)}: ${props.perUnit}`,
      `- ${escapeMarkdown(props.extraLabel)}: ${props.extraPercent}%`,
      `- ${escapeMarkdown(props.resultLabel)}: ${units} × ${props.currency} ${props.unitPrice} = ${props.currency} ${total}`,
    ].join('\n')
  },
})
