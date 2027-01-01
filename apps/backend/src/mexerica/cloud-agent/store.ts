// One record per enrolled stock machine: the code waiting to be used, then the public key that
// speaks for this install. It holds no team, no person and no credential that opens anything.

import { db } from '@/lib/db'

import type { EncryptedSecret } from '@/lib/byos/secrets'

export const CLOUD_AGENT_MACHINES = 'mexerica_cloud_agent_machines'

export type AgentMachine = {
  /** The stock's machine id. */
  _id: string
  generation: number
  codeHash?: string
  codeExpiresAt?: Date
  publicKey?: string
  lastSentAt?: number
  /** The latest binding request accepted, so none is taken twice. */
  lastClaimAt?: number
  /** A hash of the address the server saw the machine come from, never the address. */
  egressHash?: string
  /** The last address the server saw, sealed with the server's secret key. */
  encryptedAddress?: EncryptedSecret
  /** Once set, only a reinstall (a new generation) clears it. */
  quarantine?: string
}

export const agentMachines = () => db().collection<AgentMachine>(CLOUD_AGENT_MACHINES)

let indexes: Promise<unknown> | undefined

export function ensureAgentIndexes(): Promise<unknown> {
  indexes ??= Promise.all([
    // One key speaks for one machine: a copied identity cannot enroll twice.
    agentMachines().createIndex(
      { publicKey: 1 },
      { unique: true, partialFilterExpression: { publicKey: { $exists: true } } },
    ),
    agentMachines().createIndex({ codeHash: 1 }),
    agentMachines().createIndex({ egressHash: 1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}
