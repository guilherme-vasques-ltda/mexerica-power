import { signedIn, stillCurrent } from '../account-request.ts'
import { call } from '../atlas/client.ts'

import { createCalendarAgentFlow } from './google-calendar-agent-flow.ts'
import { calendarPath, WRITE } from './google-calendar.ts'

export { isGoogleCalendarAgentUrl } from './google-calendar-agent-flow.ts'

const flow = createCalendarAgentFlow({
  signedIn,
  post: ({ teamId, accountId }, action, body, account) =>
    call('POST', calendarPath(teamId, 'accounts', accountId, 'agent', action), body, {
      ...WRITE,
      account,
    }),
})

export const startCalendarAgent = (teamId: string, accountId: string) =>
  flow.start({ teamId, accountId })

export const completeCalendarAgent = (raw: string) => flow.complete(raw)

export async function disconnectCalendarAgent(teamId: string, accountId: string) {
  const account = await signedIn()
  const result = await call<{ revoked?: unknown }>(
    'DELETE',
    calendarPath(teamId, 'accounts', accountId, 'agent'),
    undefined,
    { ...WRITE, account },
  )

  stillCurrent(account)
  flow.forget({ teamId, accountId })

  return { revoked: result.revoked === true }
}
