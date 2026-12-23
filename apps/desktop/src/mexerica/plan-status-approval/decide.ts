import { api } from '../../api'

import { refreshStatusRules } from './use-status-rules'

import type { StatusAnswer } from './contract'

/** Sends the owner's answer on a plan-progress card; only the server gives it a duration. */
export async function decidePlanStatus(
  teamId: string,
  botId: string,
  { toolCallId, waitId }: { toolCallId: string; waitId: string },
  answer: StatusAnswer,
) {
  const { ok } = await api.agentDecideToolApproval(
    botId,
    toolCallId,
    teamId,
    answer === 'deny' ? 'reject' : 'allow',
    {
      waitId,
      resolutionId: crypto.randomUUID(),
      ...(answer === 'sevenDays' ? { duration: answer } : {}),
    },
  )

  if (answer === 'sevenDays') void refreshStatusRules(teamId, botId)

  return ok
}
