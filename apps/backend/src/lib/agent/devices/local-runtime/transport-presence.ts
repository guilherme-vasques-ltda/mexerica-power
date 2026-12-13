// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { resolveEngineTransport } from '@/mexerica/engine/box-tunnel'

import { parseLocalRuntimeUrl } from './address'
import { tunnelBus } from './bus'
import { runtimePresenceStore } from './presence'
import { holderChannel, parseJson } from './protocol'

async function currentTransport(url: string) {
  const computer = parseLocalRuntimeUrl(url)

  if (!computer) return undefined
  const transport = computer.engineInstallationId
    ? await resolveEngineTransport({ ...computer, purpose: 'transport' })
    : { bus: tunnelBus(), presence: runtimePresenceStore() }

  return transport ? { computer, ...transport } : null
}

export async function isOnline(url: string): Promise<boolean> {
  const target = await currentTransport(url)

  if (!target) return target === undefined

  return Boolean(await target.presence.get(target.computer.userId, target.computer.deviceId))
}

export async function untilOnline(url: string): Promise<void> {
  const target = await currentTransport(url)

  if (!target) return
  const {
    computer: { userId, deviceId },
    bus,
    presence,
  } = target
  const back = Promise.withResolvers<void>()
  const stop = await bus.subscribe(holderChannel(userId, deviceId), (raw) => {
    if (parseJson<{ t?: string }>(raw)?.t === 'ping') back.resolve()
  })

  try {
    if (await presence.get(userId, deviceId)) return
    await back.promise
  } finally {
    stop()
  }
}
