// The Director mode of Berga: its settings, their limits and the strict body of an update.
// Pure, so every rule is tested without a database.
import { z } from 'zod'

import { OPENAB_PROVIDERS } from '@/lib/claude-code-preview/runtime-provider'
import { AppError } from '@/lib/errors'

import { defaultDirectorRole, defaultWakeMessage } from './director-role'

export const DIRECTOR_DECISIONS = ['gemini', 'jev'] as const
export type DirectorDecision = (typeof DIRECTOR_DECISIONS)[number]
export const DIRECTOR_MODES = ['off', 'learning', 'autonomous'] as const
export type DirectorMode = (typeof DIRECTOR_MODES)[number]

export const DIRECTOR_EFFORTS = ['low', 'medium', 'high', 'xhigh'] as const
export type DirectorEffort = (typeof DIRECTOR_EFFORTS)[number]

export const DIRECTOR_ENGINES = ['mexerica-ai', 'mexerica-engine', ...OPENAB_PROVIDERS] as const
export type DirectorEngine = (typeof DIRECTOR_ENGINES)[number]

export type DirectorModel =
  | { engine: 'berga' }
  | { engine: DirectorEngine; runtimeId?: string; model?: string; effort?: DirectorEffort }

export type DirectorFocus =
  | { kind: 'all' }
  | { kind: 'pinned'; sessionIds: string[] }
  | { kind: 'projects'; projectIds: string[] }

export const LIMIT_GUARDS = ['auto', '80', '90', 'off'] as const
export type DirectorLimitGuard = (typeof LIMIT_GUARDS)[number]

export const DEFAULT_INTERVAL_MINUTES = 60
export const MIN_INTERVAL_MINUTES = 5
export const MAX_INTERVAL_MINUTES = 1440
export const DEFAULT_DAILY_MODEL_WAKES = 12
export const MAX_DAILY_MODEL_WAKES = 48
export const DEFAULT_DAILY_NOTICES = 3
export const MAX_DAILY_NOTICES = 10
export const MAX_MODELS = 4
export const DEFAULT_COMPACTION_PERCENT = 50
export const MAX_ROLE_CHARS = 4000
export const MAX_WAKE_MESSAGE_CHARS = 500

/** The settings a person controls; the rest of the document is the Director's own state. */
export type DirectorSettings = {
  mode: DirectorMode
  intervalMinutes: number
  dailyModelWakeLimit: number
  dailyNoticeLimit: number
  models: DirectorModel[]
  decisionModel?: DirectorDecision
  decisionConnection?: string
  focus: DirectorFocus
  offerOpenChat: boolean
  role?: string
  wakeMessage?: string
  compactionPercent: number
  limitGuard: DirectorLimitGuard
  locale: string
}

export const DEFAULT_DIRECTOR_SETTINGS: DirectorSettings = {
  mode: 'learning',
  intervalMinutes: DEFAULT_INTERVAL_MINUTES,
  dailyModelWakeLimit: DEFAULT_DAILY_MODEL_WAKES,
  dailyNoticeLimit: DEFAULT_DAILY_NOTICES,
  models: [{ engine: 'berga' }],
  focus: { kind: 'all' },
  offerOpenChat: false,
  compactionPercent: DEFAULT_COMPACTION_PERCENT,
  limitGuard: 'auto',
  locale: 'en',
}

const id = z.string().regex(/^[\w.:-]{1,128}$/u)
const modelName = z
  .string()
  .trim()
  .regex(/^[\w./:@+-]{1,100}$/u)

const personalModel = z
  .object({
    engine: z.literal('mexerica-engine'),
    runtimeId: z.string().regex(/^local_[\w-]{1,394}$/u),
    model: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .regex(/^[^\p{Cc}]+$/u),
  })
  .strict()

const modelSchema = z.union([
  personalModel,
  z.object({ engine: z.literal('berga') }).strict(),
  z
    .object({
      engine: z.enum(DIRECTOR_ENGINES).exclude(['mexerica-engine']),
      model: modelName.optional(),
      effort: z.enum(DIRECTOR_EFFORTS).optional(),
    })
    .strict(),
])

const focusSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('all') }).strict(),
  z.object({ kind: z.literal('pinned'), sessionIds: z.array(id).max(50) }).strict(),
  z.object({ kind: z.literal('projects'), projectIds: z.array(id).max(20) }).strict(),
])

/** What a change may touch, without the revision it applies to. */
export const directorChanges = z
  .object({
    mode: z.enum(DIRECTOR_MODES).optional(),
    intervalMinutes: z
      .number()
      .int()
      .min(MIN_INTERVAL_MINUTES)
      .max(MAX_INTERVAL_MINUTES)
      .optional(),
    dailyModelWakeLimit: z.number().int().min(1).max(MAX_DAILY_MODEL_WAKES).optional(),
    dailyNoticeLimit: z.number().int().min(0).max(MAX_DAILY_NOTICES).optional(),
    decisionModel: z.enum(DIRECTOR_DECISIONS).nullable().optional(),
    decisionConnection: z
      .string()
      .regex(/^[a-f0-9]{64}$/u)
      .nullable()
      .optional(),
    models: z.array(modelSchema).min(1).max(MAX_MODELS).optional(),
    focus: focusSchema.optional(),
    offerOpenChat: z.boolean().optional(),
    role: z.string().trim().min(1).max(MAX_ROLE_CHARS).nullable().optional(),
    wakeMessage: z.string().trim().min(1).max(MAX_WAKE_MESSAGE_CHARS).nullable().optional(),
    compactionPercent: z.number().int().min(30).max(95).optional(),
    limitGuard: z.enum(LIMIT_GUARDS).optional(),
    locale: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,35}$/u)
      .optional(),
  })
  .strict()

const patchSchema = directorChanges
  .extend({ revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) })
  .strict()
  .refine(
    (value) =>
      Object.entries(value as Record<string, unknown>).some(
        ([key, val]) => key !== 'revision' && val !== undefined,
      ),
    'At least one setting must be provided.',
  )

export type DirectorPatch = z.infer<typeof patchSchema>

export function parseDirectorPatch(input: unknown): DirectorPatch {
  const parsed = patchSchema.safeParse(input)

  if (parsed.success && !(parsed.data.decisionConnection && parsed.data.decisionModel))
    return parsed.data
  throw new AppError(400, 'invalid_berga_director_settings', 'Invalid Director mode settings.')
}

/** Turning the Director off needs no fresh revision: a stop must win over any stale screen. */
export const isStopPatch = (patch: DirectorPatch): boolean =>
  patch.mode === 'off' &&
  Object.entries(patch as Record<string, unknown>).every(
    ([key, val]) => ['revision', 'mode', 'locale'].includes(key) || val === undefined,
  )

/** The fields of a patch as they are stored: null brings back the default text. */
export function patchFields(patch: DirectorPatch): {
  set: Record<string, unknown>
  unset: string[]
} {
  const set: Record<string, unknown> = {}
  const unset: string[] = []

  for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
    if (key === 'revision' || value === undefined) continue
    if (value === null) unset.push(`settings.${key}`)
    else set[`settings.${key}`] = value
  }

  return { set, unset }
}

/** The text the Director works with: the person's own, or ours in their language. */
export const roleText = (settings: DirectorSettings): string =>
  settings.role ?? defaultDirectorRole(settings.locale)

export const wakeText = (settings: DirectorSettings): string =>
  settings.wakeMessage ?? defaultWakeMessage(settings.locale)

/** The share of the day's included AI tokens at which the Director stops calling a model. */
export function guardShare(guard: DirectorLimitGuard, plan: string): number | null {
  if (guard === 'off') return null
  if (guard === 'auto') return plan === 'free' ? 0.8 : 0.9

  return Number(guard) / 100
}
