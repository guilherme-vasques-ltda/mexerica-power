// MEP-2644: what a conversation selected, through the gates its turns take. Reading the listing
// itself could move an older Gmail choice, so only the plain selection and options are read.
import { partitionCredentials } from '@/lib/claude-code-preview/credential-listing'
import { resolveAvailableLocalExecDevices } from '@/lib/claude-code-preview/preview-tools/local-exec'
import { getAgentCredentialAccess } from '@/routes/agent-sessions/shared'

import { getAgentCredentialOptions } from './credential-options'

import type { SelectionRead } from '@/mexerica/conversation-move/services-read'

/** A Gmail account reaches a turn outside the selection, so having one is already a doubt. */
export function hasOtherConnections(...read: Parameters<typeof partitionCredentials>): boolean {
  return (
    read[1].personalCredentials.some(({ provider }) => provider === 'gmail') ||
    partitionCredentials(...read).selected.some(({ provider }) => provider !== 'device')
  )
}

export function moveSelection(owner: {
  teamId: string
  userId: string
  sessionId: string
}): SelectionRead {
  const { teamId, userId, sessionId } = owner
  const read = () =>
    Promise.all([
      getAgentCredentialAccess({ userId, sessionId }, teamId),
      getAgentCredentialOptions(teamId, userId),
    ])

  return {
    async offered(deviceId) {
      const ctx = { ...owner, locale: 'en' }
      const selection = read()
      const [exec, terminal] = await Promise.all([
        resolveAvailableLocalExecDevices(ctx, 'exec', selection),
        resolveAvailableLocalExecDevices(ctx, 'terminal', selection),
      ])
      const has = (devices: typeof exec) => devices.some((device) => device.deviceId === deviceId)

      return { exec: has(exec), terminal: has(terminal) }
    },
    async otherConnections() {
      return hasOtherConnections(...(await read()))
    },
  }
}
