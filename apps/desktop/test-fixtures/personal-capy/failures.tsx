// The server's answer for each reason a read can fail, as the app receives it.
const temporary = new Set(['rate_limited', 'unreachable'])

export const failureText = (reason: string) =>
  `__ATLAS_API_ERROR__${JSON.stringify({
    message: 'Unavailable',
    code: temporary.has(reason) ? 'bridge_temporary' : 'agent_unauthorized',
    details: { reason },
  })}`
