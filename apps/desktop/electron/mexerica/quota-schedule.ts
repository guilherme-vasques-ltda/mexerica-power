import { agentAccount, callJson, teamQuery } from '../agent/http.ts'
import { AccountChangedError } from '../auth-session.ts'

import type { QuotaScheduleAPI } from '../../shared/mexerica/quota-schedule.ts'

const quotaSchedule: QuotaScheduleAPI = async ({ teamId, sessionId, userId }, op) => {
  const account = await agentAccount()

  if (account.userId !== userId) throw new AccountChangedError()
  const path = `/agent/conversations/${encodeURIComponent(sessionId)}/quota-schedules`
  const query = teamQuery(teamId)

  switch (op.kind) {
    case 'list':
      return callJson('GET', path + query, undefined, 10_000, account)
    case 'schedule':
      return callJson(
        'POST',
        path + query,
        { messageId: op.messageId, offer: op.offer, text: op.text },
        10_000,
        account,
      )
    case 'cancel':
      return callJson(
        'DELETE',
        `${path}/${encodeURIComponent(op.messageId)}${query}`,
        undefined,
        10_000,
        account,
      )
    case 'dismiss':
      return callJson(
        'DELETE',
        `${path}/${encodeURIComponent(op.messageId)}${query}&dismiss=${encodeURIComponent(op.status)}`,
        undefined,
        10_000,
        account,
      )
  }
}

export const quotaScheduleChannels = {
  'agent:mexericaQuotaSchedule': (_event: unknown, ...args: Parameters<QuotaScheduleAPI>) =>
    quotaSchedule(...args),
}
