// Simulated ports on folders of this computer: independent storage, catalog, throwaway keys and
// a stand-in for the owner of the team's binding.
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'

import { generateIdentity, identityToRecipient } from 'age-encryption'

import type { Binding, CatalogEntry, RecoveryPorts, RestoreRecord } from './ports'
import type { ReentryPorts } from './reentry'

export async function simulation(storageDir: string) {
  const identities = new Map<string, string>()
  const bindings = new Map<string, Binding>()
  const catalog: CatalogEntry[] = []
  const journal = new Map<string, RestoreRecord>()
  const rotations: string[] = []
  const fenced: Binding[] = []
  const reinstalls = new Map<string, number>()
  const destinations = new Set(['team-a/machine-2/1'])
  const state = { stops: true, locked: new Set<string>() }
  const admins: Record<string, string> = { ana: 'team-a', bia: 'team-b' }

  for (const teamId of ['team-a', 'team-b']) identities.set(teamId, await generateIdentity())
  const ports: RecoveryPorts & ReentryPorts = {
    mayRecover: async (userId, teamId) => admins[userId] === teamId,
    workspaceOf: async (teamId) =>
      teamId === 'team-a' ? join(dirname(storageDir), 'source') : null,
    currentBinding: async (teamId) => bindings.get(teamId) ?? null,
    fence: async (_teamId, old) => {
      if (!state.stops) return 'unconfirmed'
      fenced.push(old)

      return 'stopped'
    },
    provenDestination: async (teamId, { machineId, generation }, destination) =>
      destination === join(dirname(storageDir), 'destination') &&
      destinations.has(`${teamId}/${machineId}/${generation}`),
    rotateIdentity: async (teamId, target, restoreId) => {
      if (rotations.includes(restoreId)) return
      rotations.push(restoreId)
      bindings.set(teamId, target)
    },
    withTeamLock: async (teamId, run) => {
      if (state.locked.has(teamId)) throw new Error('busy')
      state.locked.add(teamId)
      try {
        return await run()
      } finally {
        state.locked.delete(teamId)
      }
    },
    storage: {
      put: async (key, data) => {
        const path = join(storageDir, key)

        await mkdir(dirname(path), { recursive: true })
        try {
          await pipeline(data, createWriteStream(`${path}.partial`, { flags: 'wx' }))
          await rename(`${path}.partial`, path)
        } finally {
          await rm(`${path}.partial`, { force: true })
        }
      },
      get: async (key) => {
        await stat(join(storageDir, key))

        return createReadStream(join(storageDir, key))
      },
    },
    catalog: {
      add: async (entry) => {
        catalog.push(entry)
      },
      find: async (teamId, artifactId) =>
        catalog.find((e) => e.teamId === teamId && e.artifactId === artifactId) ?? null,
    },
    keys: {
      recipient: async (teamId) => identityToRecipient(identities.get(teamId)!),
      identity: async (teamId) => identities.get(teamId)!,
    },
    journal: {
      get: async (teamId, restoreId) => journal.get(`${teamId}/${restoreId}`) ?? null,
      save: async (record) => {
        journal.set(`${record.teamId}/${record.restoreId}`, record)
      },
    },
    reinstallOf: async (machineId) => {
      const generation = reinstalls.get(machineId)

      return generation ? { generation } : null
    },
  }

  return { ports, bindings, catalog, rotations, fenced, reinstalls, identities, state }
}
