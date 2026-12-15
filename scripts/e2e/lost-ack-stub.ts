// MEP-796: while the file E2E_DROP_ACK names exists, the backend drops the next `prompt_accepted`
// a computer sends, and the file with it, as when the network fails just after the prompt reached
// the agent. Everything else is as cli-release-stub.ts leaves it.
import { existsSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

import './cli-release-stub.ts'

type Emit = (this: unknown, type: string, event: { data?: unknown }) => void

const flag = process.env.E2E_DROP_ACK
const socket = resolve(
  import.meta.dirname,
  '../../apps/backend/src/lib/agent/devices/local-runtime/socket.ts',
)
const { DeviceRuntimeSocket } = (await import(socket)) as {
  DeviceRuntimeSocket: { prototype: { emit: Emit } }
}
const emit = DeviceRuntimeSocket.prototype.emit

DeviceRuntimeSocket.prototype.emit = function (type, event) {
  const data = typeof event.data === 'string' ? event.data : ''

  if (
    flag &&
    type === 'message' &&
    data.includes('"_openab/session/prompt_accepted"') &&
    existsSync(flag)
  ) {
    rmSync(flag, { force: true })
    console.log('[e2e] dropped one prompt_accepted')

    return
  }
  emit.call(this, type, event)
}
