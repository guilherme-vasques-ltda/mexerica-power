import { z } from 'zod'

const name = z.enum([
  'channel_read',
  'channel_post',
  'request_user_decision',
  'update_self',
  'plugin_propose',
])
const id = z.string().min(1).max(256)
const schema = z
  .object({
    v: z.literal(1),
    sessionId: id,
    turnKey: id,
    proposalId: id,
    events: z
      .array(z.object({ seq: z.number().int(), name }).strict())
      .min(1)
      .max(128),
    end: z.object({ lastSeq: z.number().int(), proposalId: id }).strict(),
  })
  .strict()

export type PlanEvidence = z.infer<typeof schema>
type Binding = Pick<PlanEvidence, 'sessionId' | 'turnKey' | 'proposalId'>

export function planEvidence(raw: unknown, bound: Binding): PlanEvidence | undefined {
  const parsed = schema.safeParse(raw)

  if (!parsed.success) return
  const record = parsed.data
  const { events, end } = record

  if (
    record.sessionId !== bound.sessionId ||
    record.turnKey !== bound.turnKey ||
    record.proposalId !== bound.proposalId ||
    end.proposalId !== bound.proposalId ||
    end.lastSeq !== events.length ||
    !events.every(
      (event, i) =>
        event.seq === i + 1 && (event.name === 'plugin_propose') === (i === events.length - 1),
    )
  )
    return

  return record
}
