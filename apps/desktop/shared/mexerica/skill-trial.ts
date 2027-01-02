// Does it really help: the same three requests answered with a skill and without it, by the
// person's own AI. An old server does not announce it, and the Skills page shows nothing new.
const STATUSES = ['running', 'stopped', 'marking', 'finished'] as const
const SIDES = ['a', 'b'] as const

export const TRIAL_REQUESTS = 3
/** Each request is answered twice. */
export const TRIAL_ANSWERS = TRIAL_REQUESTS * 2

export type TrialSide = (typeof SIDES)[number]
export type TrialCase = {
  prompt: string
  answers?: Partial<Record<TrialSide, string>>
  right?: Partial<Record<TrialSide, boolean>>
  /** Only when every answer is marked: until then nothing names the one with the skill. */
  withSide?: TrialSide
}
export type SkillTrial = {
  id: string
  ai: string
  status: (typeof STATUSES)[number]
  failure?: string
  done: number
  total: number
  cases: TrialCase[]
  score?: { with: number; without: number }
  /** Absent while the AI's next reading has not come; empty when it does not say. */
  spent?: { id: string; label: string; from: number; to: number }[]
  createdAt: string
}
export type TrialAi = { runtimeId: string; label: string; provider: string }
export type TrialOffer = {
  ais: TrialAi[]
  /** Files of the skill that a test does not use. */
  otherFiles: number
  item?: SkillTrial
  /** The skill changed after the test. */
  changed: boolean
}
export type TrialRef = { name: string; id: string }
export type TrialStart = TrialRef & { runtimeId: string; requests: string[] }
export type TrialMark = TrialRef & { index: number; side: TrialSide; right: boolean }

type Fields = Record<string, unknown>

const record = (value: unknown): Fields | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : null
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const isNumber = (value: unknown): value is number => typeof value === 'number'
const isText = (value: unknown): value is string => typeof value === 'string'

export const offersTrial = (value: unknown): boolean => record(value)?.skillTrial === 1

function parseSides<T>(value: unknown, is: (one: unknown) => one is T) {
  const given = record(value) ?? {}
  const sides: Partial<Record<TrialSide, T>> = {}

  for (const side of SIDES) {
    const one = given[side]

    if (is(one)) sides[side] = one
  }

  return sides
}

function parseCase(value: unknown, finished: boolean): TrialCase[] {
  const one = record(value)
  const withSide = SIDES.find((side) => side === one?.withSide)

  if (!one || !isText(one.prompt)) return []

  return [
    {
      prompt: one.prompt,
      answers: parseSides(one.answers, isText),
      right: parseSides(one.right, (mark) => typeof mark === 'boolean'),
      ...(finished && withSide && { withSide }),
    },
  ]
}

function parseSpent(value: unknown) {
  return list(value).flatMap((window) => {
    const { id, label, from, to } = record(window) ?? {}

    return isText(id) && isText(label) && isNumber(from) && isNumber(to)
      ? [{ id, label, from, to }]
      : []
  })
}

function parseTrial(value: unknown): SkillTrial | undefined {
  const item = record(value)
  const status = STATUSES.find((known) => known === item?.status)

  if (!item || !status || !isText(item.id) || !isNumber(item.done) || !isNumber(item.total)) return
  const score = record(item.score)

  return {
    id: item.id,
    ai: isText(item.ai) ? item.ai : '',
    status,
    ...(isText(item.failure) && { failure: item.failure }),
    done: item.done,
    total: item.total,
    cases: list(item.cases).flatMap((one) => parseCase(one, status === 'finished')),
    ...(isNumber(score?.with) &&
      isNumber(score.without) && { score: { with: score.with, without: score.without } }),
    ...(Array.isArray(item.spent) && { spent: parseSpent(item.spent) }),
    createdAt: isText(item.createdAt) ? item.createdAt : '',
  }
}

export function parseTrialItem(value: unknown): SkillTrial {
  const item = parseTrial(record(value)?.item)

  if (!item) throw new Error('Unreadable skill test')

  return item
}

export function parseTrialOffer(value: unknown): TrialOffer {
  const offer = record(value)
  const item = parseTrial(offer?.item)

  return {
    ais: list(offer?.ais).flatMap((one) => {
      const { runtimeId, label, provider } = record(one) ?? {}

      return isText(runtimeId) && isText(label) && isText(provider)
        ? [{ runtimeId, label, provider }]
        : []
    }),
    otherFiles: isNumber(offer?.otherFiles) ? offer.otherFiles : 0,
    ...(item && { item }),
    changed: offer?.changed === true,
  }
}
