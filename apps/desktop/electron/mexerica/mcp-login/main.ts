import { createHash } from 'node:crypto'

import { shell } from 'electron'

import { credentialServices } from '../../../../../brand/credential-services.ts'
import { signedIn } from '../../account-request.ts'
import { keychainFor, secureStorageEnabled } from '../../auth/token-store.ts'
import { enrolledKey } from '../../vault/vault.ts'

import { createDeviceLogin } from './device.ts'
import { MCP_DEVICE_LOGIN } from './provider.ts'

import type { Binding, Challenge, DeviceGrant, SealedGrant } from './device.ts'

export function desktopMcpLogin(channel: {
  confirmed(binding: Binding, deviceId: string): Promise<boolean>
  live(challenge: Challenge): Promise<boolean>
}) {
  if (!MCP_DEVICE_LOGIN || !secureStorageEnabled()) return null
  const vault = keychainFor(credentialServices.vault)
  const key = async (grant: DeviceGrant) => {
    const { api, userId } = await signedIn()

    if (!userId || grant.userId !== userId) throw new Error('MCP device unavailable')

    return `mcp:${createHash('sha256')
      .update(JSON.stringify([api, userId, grant.deviceId, grant.id]))
      .digest('hex')}`
  }
  const writes = new Set<string>()

  return createDeviceLogin({
    async trusted(binding) {
      const { userId } = await signedIn()
      const device = await enrolledKey()

      if (
        userId !== binding.userId ||
        device.deviceId !== binding.deviceId ||
        !(await channel.confirmed(binding, device.deviceId))
      )
        return null

      return device.privateKey
    },
    open: (url) => shell.openExternal(url),
    live: (challenge) => channel.live(challenge),
    async load(grant) {
      const value = await vault.get(await key(grant))

      return value ? (JSON.parse(value) as SealedGrant) : undefined
    },
    async swap(old, next, grant) {
      const id = await key(grant)

      if (writes.has(id)) return false
      writes.add(id)
      try {
        const saved = await vault.get(id)

        if (saved !== (old ? JSON.stringify(old) : null)) return false
        if (next) await vault.set(id, JSON.stringify(next))
        else await vault.delete(id)

        return true
      } finally {
        writes.delete(id)
      }
    },
  })
}
