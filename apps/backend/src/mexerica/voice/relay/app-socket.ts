import type { ServerWebSocket } from 'bun'
import type { WSContext } from 'hono/ws'
import type { RelayCall } from './call'

/** The app's side of the relay socket. */
export function appSocket(ws: WSContext): ConstructorParameters<typeof RelayCall>[0]['socket'] {
  const raw = ws.raw as ServerWebSocket<unknown>

  return {
    send: (data) => raw.send(data) !== 0,
    close: (code, reason) => ws.close(code, reason),
    bufferedAmount: () =>
      (ws.raw as { getBufferedAmount?: () => number } | undefined)?.getBufferedAmount?.() ?? 0,
  }
}
