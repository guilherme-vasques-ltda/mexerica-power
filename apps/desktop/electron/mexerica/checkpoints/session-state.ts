// Whether openab still runs one session (MEP-1305), asked over a control connection like
// `runtime-turn.ts` does, but telling "stopped" apart from "did not answer".
import type { SocketLike } from '../../main/local-runtime/tunnel-streams.ts'

export function sessionRunning(
  socket: SocketLike | null,
  sessionId: string,
  timeoutMs = 3_000,
): Promise<boolean | undefined> {
  if (!socket) return Promise.resolve(undefined)

  return new Promise((resolve) => {
    let settled = false
    const done = (answer: boolean | undefined) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(answer)
      socket.close()
    }
    const timer = setTimeout(() => done(undefined), timeoutMs)
    const call = (id: number, method: string, params: object) =>
      socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))

    socket.addEventListener('open', () => call(1, 'initialize', { protocolVersion: 1 }))
    socket.addEventListener('message', ({ data }) => {
      let reply: {
        id?: unknown
        result?: { sessions?: { sessionId?: unknown; state?: unknown }[] }
        error?: unknown
      }

      try {
        reply = JSON.parse(String(data)) as typeof reply
      } catch {
        return
      }
      if (reply.error) done(undefined)
      else if (reply.id === 1) call(2, '_openab/runtime/state', {})
      else if (reply.id === 2) {
        const sessions = reply.result?.sessions

        if (!Array.isArray(sessions)) return done(undefined)
        done(sessions.some((item) => item.sessionId === sessionId && item.state === 'active'))
      }
    })
    socket.addEventListener('close', () => done(undefined))
    socket.addEventListener('error', () => done(undefined))
  })
}
