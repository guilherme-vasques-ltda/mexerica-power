import { config } from '@/config'

import type { AgentDevice } from '@/lib/agent/devices/store'

export type NestedCall = { action: 'probe' } | { action: 'run'; script: string; timeoutMs: number }

const client =
  '/usr/bin/env -i /opt/mexerica-machine/node/bin/node /opt/mexerica-machine/sandbox/client.mjs'

export function nestedAllowed(device: AgentDevice, allowed = config.mexericaSandboxStockDevices) {
  return (
    device.box?.provider === 'stock' &&
    device.platform === 'linux' &&
    (device.allowLocalExec || allowed.has(device.deviceId))
  )
}

/** Render from structured input only. Never accept a host command or a shell option. */
export function clientCall(call: NestedCall) {
  if (call.action === 'probe') return { command: client + ' probe', timeoutMs: 3000 }
  const { script, timeoutMs } = call

  if (
    call.action !== 'run' ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    typeof script !== 'string' ||
    !script.trim() ||
    script.includes('\0') ||
    Buffer.byteLength(script) > 48 * 1024
  )
    return null

  const bytes = Buffer.from(script).toString('base64')
  const limit = Math.min(timeoutMs, 20_000)

  return {
    command: `printf '%s' '${bytes}' | ${client} run ${limit}`,
    timeoutMs: Math.min(timeoutMs, 25_000),
  }
}
