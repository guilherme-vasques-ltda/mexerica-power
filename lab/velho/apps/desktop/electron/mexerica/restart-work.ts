import { authSession } from '../auth-session.ts'
import { call } from '../atlas/client.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'
import { taskActivity } from '../main/local-runtime/sleep-prevention-electron.ts'
import { localTerminals } from '../local-terminal.ts'
import { runtimeTerminals } from '../runtime-terminal.ts'
import { hasSshSessions } from '../terminal.ts'

export function terminalsHoldRestart() {
  return localTerminals.hasLiveSession() || runtimeTerminals.hasLiveSession() || hasSshSessions()
}

export const workStreamsHoldRestart = () => taskActivity.restartStreamsOpen()

export async function desktopWorkReadyForRestart() {
  const account = authSession.current()

  // Signed out, no Bot can reach this computer; open terminals are asked about apart.
  if (!account) return true
  const id = encodeURIComponent(readDeviceIdentity().deviceId)
  const [server, local] = await Promise.all([
    call<{ idle?: unknown }>('GET', `/agent/devices/${id}/desktop-restart`, undefined, {
      retry: false,
      timeoutMs: 3000,
    }),
    taskActivity.knownIdle(),
  ])

  return account === authSession.current() && server?.idle === true && local
}
