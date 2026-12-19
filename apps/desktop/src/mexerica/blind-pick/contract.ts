export const BLIND_PICK_CRITERIA = [
  'complete',
  'format',
  'grounded',
  'numbers',
  'ready',
  'clean',
] as const

export type BlindPickCriterion = (typeof BLIND_PICK_CRITERIA)[number]
export type BlindPickOptionId = 'A' | 'B'
export type BlindPickChoice = BlindPickOptionId | 'neither'
export type BlindPickStatus = 'open' | 'picked' | 'discarded'
export type BlindPickChecks = Record<BlindPickCriterion, boolean>
export const BLIND_PICK_LIMITS = {
  candidateText: 20_000,
  prompt: 2_000,
  note: 500,
  label: 160,
} as const

export type BlindPickOpenOption = { optionId: BlindPickOptionId; text: string }
export type BlindPickRevealedOption = BlindPickOpenOption & { sessionId: string; label: string }
type BlindPickBaseView = {
  id: string
  sourceSessionId: string
  revision: number
  promptSummary?: string
  criteria: BlindPickCriterion[]
  antiLengthBias: true
  createdAt: string
}
export type BlindPickOpenView = BlindPickBaseView & {
  status: 'open'
  options: [BlindPickOpenOption, BlindPickOpenOption]
}
export type BlindPickRevealedView = BlindPickBaseView & {
  status: 'picked' | 'discarded'
  choice: BlindPickChoice
  checks: BlindPickChecks
  note?: string
  revealedAt: string
  winnerSessionId?: string
  options: [BlindPickRevealedOption, BlindPickRevealedOption]
}
export type BlindPickView = BlindPickOpenView | BlindPickRevealedView
export type BlindPickAccountScope = { teamId: string; userId: string }
export type BlindPickScope = BlindPickAccountScope & { sourceSessionId: string }
export type CreateBlindPickPayload = {
  sourceSessionId: string
  promptSummary?: string
  candidates: [
    { sessionId: string; text: string; label?: string },
    { sessionId: string; text: string; label?: string },
  ]
}
export type PickBlindOptionPayload = {
  choice: BlindPickChoice
  checks: BlindPickChecks
  note?: string
}
export type BlindPickOp =
  | { kind: 'list'; sourceSessionId?: string; limit?: number }
  | { kind: 'get'; id: string }
  | { kind: 'create'; input: CreateBlindPickPayload }
  | { kind: 'pick'; id: string; input: PickBlindOptionPayload }
export type BlindPickResponse =
  { ok: true; value: unknown } | { ok: false; status: number; code?: string; message: string }
export type BlindPickArgs = [scope: BlindPickAccountScope, op: BlindPickOp]
export type BlindPickRequest = (...args: BlindPickArgs) => Promise<BlindPickResponse>

export class BlindPickError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'BlindPickError'
    this.status = status
    this.code = code
  }
}

export const emptyBlindPickChecks = (): BlindPickChecks => ({
  complete: false,
  format: false,
  grounded: false,
  numbers: false,
  ready: false,
  clean: false,
})

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0

function parseChecks(value: unknown): BlindPickChecks | null {
  if (!isRecord(value)) return null
  const out = {} as BlindPickChecks

  for (const key of BLIND_PICK_CRITERIA) {
    if (typeof value[key] !== 'boolean') return null
    out[key] = value[key]
  }

  return out
}

function parseCriteria(value: unknown): BlindPickCriterion[] | null {
  if (!Array.isArray(value) || value.length !== BLIND_PICK_CRITERIA.length) return null
  for (let i = 0; i < BLIND_PICK_CRITERIA.length; i += 1) {
    if (value[i] !== BLIND_PICK_CRITERIA[i]) return null
  }

  return [...BLIND_PICK_CRITERIA]
}

function parseOpenOptions(value: unknown): [BlindPickOpenOption, BlindPickOpenOption] | null {
  if (!Array.isArray(value) || value.length !== 2) return null
  const parsed: BlindPickOpenOption[] = []

  for (const item of value) {
    if (!isRecord(item) || (item.optionId !== 'A' && item.optionId !== 'B')) return null
    if (!isNonEmptyString(item.text)) return null
    parsed.push({ optionId: item.optionId, text: item.text })
  }
  if (parsed[0].optionId === parsed[1].optionId) return null

  return [parsed[0], parsed[1]]
}

function parseRevealedOptions(
  value: unknown,
): [BlindPickRevealedOption, BlindPickRevealedOption] | null {
  if (!Array.isArray(value) || value.length !== 2) return null
  const parsed: BlindPickRevealedOption[] = []

  for (const item of value) {
    if (!isRecord(item) || (item.optionId !== 'A' && item.optionId !== 'B')) return null
    if (!isNonEmptyString(item.text) || !isNonEmptyString(item.sessionId)) return null
    if (!isNonEmptyString(item.label)) return null
    parsed.push({
      optionId: item.optionId,
      text: item.text,
      sessionId: item.sessionId,
      label: item.label,
    })
  }
  if (parsed[0].optionId === parsed[1].optionId) return null

  return [parsed[0], parsed[1]]
}

function parseBase(raw: Record<string, unknown>): BlindPickBaseView | null {
  if (!isNonEmptyString(raw.id) || !isNonEmptyString(raw.sourceSessionId)) return null
  if (typeof raw.revision !== 'number' || !Number.isSafeInteger(raw.revision) || raw.revision < 1)
    return null
  if (raw.antiLengthBias !== true || !isNonEmptyString(raw.createdAt)) return null
  const criteria = parseCriteria(raw.criteria)

  if (!criteria) return null
  if (raw.promptSummary !== undefined && typeof raw.promptSummary !== 'string') return null

  return {
    id: raw.id,
    sourceSessionId: raw.sourceSessionId,
    revision: raw.revision,
    ...(raw.promptSummary ? { promptSummary: raw.promptSummary } : {}),
    criteria,
    antiLengthBias: true,
    createdAt: raw.createdAt,
  }
}

function parseRevealedView(
  base: BlindPickBaseView,
  value: Record<string, unknown>,
): BlindPickRevealedView | null {
  if (value.status !== 'picked' && value.status !== 'discarded') return null
  if (value.choice !== 'A' && value.choice !== 'B' && value.choice !== 'neither') return null
  const checks = parseChecks(value.checks)
  const options = parseRevealedOptions(value.options)

  if (!checks || !options || !isNonEmptyString(value.revealedAt)) return null
  if (value.note !== undefined && typeof value.note !== 'string') return null
  if (value.winnerSessionId !== undefined && typeof value.winnerSessionId !== 'string') return null

  return {
    ...base,
    status: value.status,
    choice: value.choice,
    checks,
    ...(value.note ? { note: value.note } : {}),
    revealedAt: value.revealedAt,
    ...(value.winnerSessionId ? { winnerSessionId: value.winnerSessionId } : {}),
    options,
  }
}

/** Parses a blind-pick API payload; open views never retain hidden session or label fields. */
export function parseBlindPickView(value: unknown): BlindPickView | null {
  if (!isRecord(value)) return null
  const base = parseBase(value)

  if (!base) return null
  if (value.status === 'open') {
    const options = parseOpenOptions(value.options)

    return options ? { ...base, status: 'open', options } : null
  }

  return parseRevealedView(base, value)
}

export function parseBlindPickList(value: unknown): BlindPickView[] {
  const rows = isRecord(value) && Array.isArray(value.items) ? value.items : value

  return Array.isArray(rows)
    ? rows.map(parseBlindPickView).filter((item): item is BlindPickView => item !== null)
    : []
}

async function callBlindPick(
  request: BlindPickRequest,
  scope: BlindPickAccountScope,
  op: BlindPickOp,
): Promise<unknown> {
  const response = await request(scope, op)

  if (!response.ok) throw new BlindPickError(response.message, response.status, response.code)

  return response.value
}

export async function listBlindPicks(
  scope: BlindPickScope,
  request: BlindPickRequest,
): Promise<BlindPickView[]> {
  try {
    const raw = await callBlindPick(
      request,
      { teamId: scope.teamId, userId: scope.userId },
      { kind: 'list', sourceSessionId: scope.sourceSessionId },
    )

    return parseBlindPickList(raw)
  } catch (error) {
    if (error instanceof BlindPickError && error.status === 404) return []
    throw error
  }
}

export async function getBlindPick(
  scope: BlindPickAccountScope,
  id: string,
  request: BlindPickRequest,
): Promise<BlindPickView | null> {
  try {
    return parseBlindPickView(await callBlindPick(request, scope, { kind: 'get', id }))
  } catch (error) {
    if (error instanceof BlindPickError && error.status === 404) return null
    throw error
  }
}

export async function createBlindPick(
  scope: BlindPickAccountScope,
  input: CreateBlindPickPayload,
  request: BlindPickRequest,
): Promise<BlindPickView> {
  const parsed = parseBlindPickView(await callBlindPick(request, scope, { kind: 'create', input }))

  if (!parsed) throw new BlindPickError('Unexpected blind comparison response', 0)

  return parsed
}

export async function pickBlindOption(
  scope: BlindPickAccountScope,
  id: string,
  input: PickBlindOptionPayload,
  request: BlindPickRequest,
): Promise<BlindPickView> {
  const raw = await callBlindPick(request, scope, { kind: 'pick', id, input })
  const parsed = parseBlindPickView(raw)

  if (!parsed) throw new BlindPickError('Unexpected blind comparison response', 0)

  return parsed
}
