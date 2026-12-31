import { z } from 'zod'

export const TURN_ENDINGS = ['normal', 'interrupted', 'failed'] as const

export type TurnEnding = (typeof TURN_ENDINGS)[number]

export const SETTINGS = ['model', 'effort', 'fast'] as const

export type WorkSetting = (typeof SETTINGS)[number]

export type AskedSetting = { value: string; source: 'chosen' | 'inherited'; applied: boolean }

/** What was asked when the work was delegated. It is never proof of what ran. */
export type WorkRequest = Partial<Record<WorkSetting, AskedSetting>> & {
  at: Date
  runtimeId?: string
  runtimeLabel?: string
  agentChosen: boolean
}

/**
 * `responded`: the provider's own response named the model. `configured`: the connection named the
 * model it was set to, which does not prove which one answered. Absent reads as `configured`.
 */
export type ModelSource = 'responded' | 'configured'

/** The last turn only. `models` is what the connection reported, null when it reported none. */
export type LastTurn = {
  startedAt: Date
  at: Date
  ended: TurnEnding
  runtimeId?: string
  runtimeLabel?: string
  models: string[] | null
  modelSource?: ModelSource
  comparison?: 'same' | 'different' | 'unknown'
  repicked?: true
}

/** A turn another run carries to its end: what the first one knew of it. */
export type HandedTurn = {
  key: string
  startedAt: Date
  runtimeId?: string
  models: string[]
  configured?: true
}

const asked = z.strictObject({
  value: z.string(),
  source: z.enum(['chosen', 'inherited']),
  applied: z.boolean(),
})

export const workExecutionSchema = z.strictObject({
  asked: z
    .strictObject({
      at: z.string(),
      agentChosen: z.boolean(),
      runtimeLabel: z.string().optional(),
      model: asked.optional(),
      effort: asked.optional(),
      fast: asked.optional(),
    })
    .optional(),
  lastTurn: z
    .strictObject({
      at: z.string(),
      ended: z.enum(TURN_ENDINGS),
      runtimeLabel: z.string().optional(),
      models: z.array(z.string()).nullable(),
      modelSource: z.enum(['responded', 'configured']).optional(),
      comparison: z.enum(['same', 'different', 'unknown']).optional(),
      repicked: z.literal(true).optional(),
    })
    .optional(),
})

export type WorkExecution = z.infer<typeof workExecutionSchema>
