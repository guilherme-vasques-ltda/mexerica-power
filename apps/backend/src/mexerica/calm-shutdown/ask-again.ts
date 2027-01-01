// An approval clicked while the computer changes servers is asked again on the new connection (MEP-2656).
import { OpenAbConnectionLostError } from '@/lib/claude-code-preview/openab-acp-errors'

import { cameBack } from './moving'

type Params = Record<string, unknown>
type Ask = (params: Params) => Promise<Params>

/** The first answer may be what was lost: a decision already kept with this same content is ours. */
async function sameDecision(ask: Ask, params: Params): Promise<boolean> {
  const { decision } = await ask({
    operation: 'read',
    userId: params.userId,
    waitId: params.waitId,
  })
  const kept = decision as Params | null | undefined
  const sent = Object.entries((params.decision ?? {}) as Params).filter(
    ([key]) => key !== 'kind' && key !== 'resolvedAt',
  )

  return Boolean(kept) && sent.every(([key, value]) => Bun.deepEquals(kept?.[key], value))
}

export async function askAgainAfterMove(
  ask: Ask,
  params: Params,
  computer?: { userId: string; deviceId: string },
  back = cameBack,
): Promise<Params> {
  try {
    return await ask(params)
  } catch (error) {
    if (!(error instanceof OpenAbConnectionLostError) || !(await back(computer))) throw error
  }
  const answer = await ask(params)

  if (params.operation !== 'resolve' || answer.resolved !== false) return answer

  return (await sameDecision(ask, params)) ? { ...answer, resolved: true } : answer
}
