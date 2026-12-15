import { AppError } from '@/lib/errors'
import {
  enforceConfiguredConnectionPolicy,
  mongoConnectionPolicyStore,
} from '@/mexerica/connection-policy-store'

import type { ConnectionPair, ConnectionPolicyStore } from '@/mexerica/connection-policy-store'

export async function resolveOrdinaryPolicy(
  pair: ConnectionPair,
  explicitSelection: boolean,
  store: Pick<ConnectionPolicyStore, 'read'> = mongoConnectionPolicyStore,
) {
  const policy = await store.read(pair)
  let configured: boolean

  try {
    configured = await enforceConfiguredConnectionPolicy(
      pair,
      { effects: null, verified: true },
      { ...mongoConnectionPolicyStore, read: () => Promise.resolve(policy) },
    )
  } catch (error) {
    if (error instanceof AppError && error.code === 'connection_policy_denied') return
    throw error
  }
  if (!configured) return explicitSelection ? ({ kind: 'legacy', revision: 0 } as const) : undefined
  if (policy?.mode === 'all') return { kind: 'all', revision: policy.revision } as const
}
