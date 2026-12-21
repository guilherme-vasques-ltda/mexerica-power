import path from 'node:path'

import { createCredentialBroker } from './broker.ts'
import { fileAudit } from './transport.ts'
import { createCredentialStore } from './store.ts'

import type { RuntimeProcess } from '../../main/local-runtime/controller-types.ts'
import type { KeyStore } from '../../main/mexerica/compatible-connection.ts'
import type { ScopeSource } from './store.ts'
import type { BrokerOptions, CredentialBroker } from './broker.ts'

export const AUDIT_FILE = 'agent-credentials-audit.log'

/** The credentials the person authorized on this computer, and the counter that serves them. */
export function createAgentCredentials(
  dir: () => string,
  keys: KeyStore,
  scope: ScopeSource,
  overrides: Partial<
    Pick<BrokerOptions, 'audit' | 'transport' | 'resolveTarget' | 'now' | 'lifetimeMs'>
  > = {},
) {
  const store = createCredentialStore(dir, keys, scope)
  const broker = createCredentialBroker({
    store,
    audit: fileAudit(() => path.join(dir(), AUDIT_FILE)),
    ...overrides,
  })

  return { store, broker }
}

/**
 * An agent process on this computer started with the way to the counter in its environment: a
 * socket only it holds, shut when it exits, stops or fails to start. An agent on a machine
 * Mexerica made gets none, and a counter that cannot open leaves the agent without one.
 */
export function withAgentCredentials(
  process: RuntimeProcess,
  broker: CredentialBroker,
  helperPath?: () => string,
): RuntimeProcess {
  let held: { close: () => void } | undefined
  const release = () => {
    held?.close()
    held = undefined
  }

  const handOut = (agent: string): Record<string, string> => {
    try {
      const grant = broker.grantAgent({ agent })

      held = grant

      return { ...grant.env, ...(helperPath ? { MEXERICA_CREDENTIAL_HELPER: helperPath() } : {}) }
    } catch {
      return {}
    }
  }

  process.onExit(release)

  return {
    ...process,
    start: async (options) => {
      release()
      if (options.ownsMachine) return process.start(options)
      const env = handOut(options.provider)

      try {
        return await process.start({ ...options, secretEnv: { ...options.secretEnv, ...env } })
      } catch (error) {
        release()
        throw error
      }
    },
    stop: () => {
      release()

      return process.stop()
    },
    onExit: (listener) => process.onExit(listener),
  }
}
