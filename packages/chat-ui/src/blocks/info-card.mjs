import { z } from 'zod'

import {
  MAX_INFO_CARD_STATS,
  MAX_STAT_DELTA_LENGTH,
  MAX_STAT_UNIT_LENGTH,
  MAX_STAT_VALUE_LENGTH,
  MAX_SUBTITLE_LENGTH,
  MAX_TITLE_LENGTH,
} from '../limits.mjs'
import { isoDateOrDateTimeSchema } from '../url.mjs'

export const DELTA_DIRECTIONS = ['up', 'down', 'flat']
export const DELTA_GOOD_DIRECTIONS = ['up', 'down']

const DELTA_ARROW = {
  up: '▲',
  down: '▼',
  flat: '→',
}

export const infoCardDeltaSchema = z
  .object({
    value: z.string().trim().min(1).max(MAX_STAT_DELTA_LENGTH),
    direction: z.enum(DELTA_DIRECTIONS),
    good: z.enum(DELTA_GOOD_DIRECTIONS).optional(),
  })
  .strict()

export const infoCardStatSchema = z
  .object({
    label: z.string().trim().min(1).max(MAX_TITLE_LENGTH),
    value: z.union([z.number().finite(), z.string().trim().min(1).max(MAX_STAT_VALUE_LENGTH)]),
    unit: z.string().trim().min(1).max(MAX_STAT_UNIT_LENGTH).optional(),
    delta: infoCardDeltaSchema.optional(),
  })
  .strict()

export const infoCardPropsSchema = z
  .object({
    title: z.string().trim().min(1).max(MAX_TITLE_LENGTH),
    subtitle: z.string().trim().min(1).max(MAX_SUBTITLE_LENGTH).optional(),
    stats: z.array(infoCardStatSchema).min(1).max(MAX_INFO_CARD_STATS),
    source: z.string().trim().min(1).max(MAX_TITLE_LENGTH).optional(),
    asOf: isoDateOrDateTimeSchema.optional(),
  })
  .strict()

export const INFO_CARD_LIMITS = Object.freeze({
  maxTitleLength: MAX_TITLE_LENGTH,
  maxSubtitleLength: MAX_SUBTITLE_LENGTH,
  minStats: 1,
  maxStats: MAX_INFO_CARD_STATS,
})

function formatStatLine(stat) {
  const valueText = stat.unit ? `${stat.value} ${stat.unit}` : `${stat.value}`
  if (!stat.delta) {
    return `- ${stat.label}: ${valueText}`
  }
  const arrow = DELTA_ARROW[stat.delta.direction]
  return `- ${stat.label}: ${valueText} (${arrow} ${stat.delta.value})`
}

export function infoCardToMarkdown(block) {
  const { title, subtitle, stats, source, asOf } = block.props
  const sections = []

  const heading = subtitle ? `**${title}**\n${subtitle}` : `**${title}**`
  sections.push(heading)
  sections.push(stats.map(formatStatLine).join('\n'))

  const metaParts = []
  if (source) metaParts.push(source)
  if (asOf) metaParts.push(asOf)
  if (metaParts.length > 0) {
    sections.push(`*${metaParts.join(' · ')}*`)
  }

  return sections.join('\n\n')
}

export const infoCardBlockSpec = Object.freeze({
  type: 'info-card',
  version: 1,
  schema: infoCardPropsSchema,
  toMarkdown: infoCardToMarkdown,
  limits: INFO_CARD_LIMITS,
})
