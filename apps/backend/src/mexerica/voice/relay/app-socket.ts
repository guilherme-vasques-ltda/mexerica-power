import type { ServerWebSocket } from 'bun'
import type { WSContext } from 'hono/ws'
import type { RelayCall } from './call'

/** The app's side of a call, as the call uses it. `closing` runs right before it is closed. */
export function appSocket(
  ws: WSContext,
  closing: () => void,
): ConstructorParameters<typeof RelayCall>[0]['socket'] {
  const raw = ws.raw as ServerWebSocket<unknown>

  return {
    send: (data) => raw.send(data) !== 0,
    close: (code, reason) => {
      closing()
      ws.close(code, reason)
    },
    bufferedAmount: () =>
      (ws.raw as { getBufferedAmount?: () => number } | undefined)?.getBufferedAmount?.() ?? 0,
  }
}
