export const DEFAULT_PREPARE_AT = 150_000
export const PREPARE_MIN = 20_000
export const TOKEN_STEP = 1_000

export type SummaryLimits = { prepareAt: number; applyAt: number }
export type SummaryTarget = { instanceId: string; teamId: string; chatId: string; model: string }
export type SummaryOffer = {
  maxApplyAt: number
  limits: SummaryLimits | null
  phase: 'off' | 'waiting' | 'preparing' | 'ready' | 'applied' | 'failed'
}

export function validSummaryLimits(value: unknown, maxApplyAt: number): value is SummaryLimits {
  if (!value || typeof value !== 'object') return false
  const { prepareAt, applyAt } = value as Partial<SummaryLimits>
  const valid = (count: unknown): count is number =>
    typeof count === 'number' && Number.isSafeInteger(count) && count % TOKEN_STEP === 0

  return (
    valid(prepareAt) &&
    valid(applyAt) &&
    prepareAt >= PREPARE_MIN &&
    applyAt > prepareAt &&
    applyAt <= maxApplyAt
  )
}

export const maxSummaryApply = (nativeAt: number) =>
  Math.floor((nativeAt - TOKEN_STEP) / TOKEN_STEP) * TOKEN_STEP
