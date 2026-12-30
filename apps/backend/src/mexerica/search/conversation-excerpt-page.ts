import { z } from 'zod'

import type { AgentMessage } from '@/lib/agent/db/shared'
import type { Filter, Sort } from 'mongodb'

const instant = z.iso.datetime({ offset: true })
const query = z.string().trim().min(1).max(200)
const period = z.object({ start: instant, end: instant }).strict()
const cursorPattern = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)_(\d+)$/u

export const excerptArguments = {
  find: query.optional(),
  period: period
    .optional()
    .describe(
      'Message creation interval, including start and excluding end. Give each time an explicit UTC offset or Z.',
    ),
  cursor: z
    .string()
    .max(48)
    .regex(cursorPattern)
    .optional()
    .describe('The next_cursor from a find page. Keep the same conversation, query and period.'),
  passage: z
    .object({
      message_id: z.string().min(1).max(128),
      revision: z.string().regex(/^[a-f0-9]{64}$/u),
      query,
    })
    .strict()
    .optional(),
}

export type ExcerptArguments = z.output<z.ZodObject<typeof excerptArguments>>
export type Passage = NonNullable<ExcerptArguments['passage']>
export type Search = {
  find: string
  period?: NonNullable<ExcerptArguments['period']>
  cursor?: string
  fromIndex?: number
  limit?: number
}

type ExcerptPage = { order: 'index' | 'time'; filter: Filter<AgentMessage>; sort: Sort }

export function excerptPage(input: Search): ExcerptPage | null {
  if (input.fromIndex !== undefined) {
    if (input.period || input.cursor) return null

    return {
      order: 'index',
      filter: { index: { $gte: input.fromIndex } },
      sort: { index: 1 },
    }
  }
  const checked = input.period && period.safeParse(input.period)

  if (checked && !checked.success) return null
  const start = checked && new Date(checked.data.start)
  const end = checked && new Date(checked.data.end)

  if (start && end && start >= end) return null
  const bounds = {
    $type: 'date' as const,
    ...(start && end ? { $gte: start, $lt: end } : {}),
  }
  const match = input.cursor && cursorPattern.exec(input.cursor)

  if (input.cursor && !match) return null
  const filter: Filter<AgentMessage> = { createdAt: bounds }

  if (match) {
    const time = new Date(match[1]!)
    const index = Number(match[2])

    if (
      !Number.isFinite(time.getTime()) ||
      time.toISOString() !== match[1] ||
      !Number.isSafeInteger(index) ||
      (start && time < start) ||
      (end && time >= end)
    )
      return null
    filter.$or = [{ createdAt: { $lt: time } }, { createdAt: time, index: { $lt: index } }]
  }

  return { order: 'time', filter, sort: { createdAt: -1, index: -1 } }
}

export function excerptCursor({ createdAt, index }: Pick<AgentMessage, 'createdAt' | 'index'>) {
  return `${createdAt.toISOString()}_${index}`
}
