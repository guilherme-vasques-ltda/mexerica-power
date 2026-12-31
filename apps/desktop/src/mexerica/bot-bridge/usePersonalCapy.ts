import { useSyncExternalStore } from 'react'

import { readCapabilities } from '../../../shared/mexerica/bot-bridge-capabilities'
import { useSharedTaskScope } from '../shared-tasks/useSharedTasks'

import { useCapyHealth } from './personal-capy-health'
import { useCapy } from './personal-capy-queries'
import {
  capyConnectionState,
  selectedCaptains,
  subscribeCapyConnection,
} from './personal-capy-session'

import type { Catalog, ReadOp, Scope } from './personal-capy-queries'

/** The person's own Capy connection in this team, when the server offers it. */
export function usePersonalCapyScope(teamId: string, active: boolean) {
  const taskScope = useSharedTaskScope(teamId)
  const change = useSyncExternalStore(
    subscribeCapyConnection,
    capyConnectionState,
    capyConnectionState,
  )
  const scope = taskScope && { ...taskScope, connectionVersion: change.version }
  const capability = useCapy<unknown>(scope, { kind: 'capabilities' }, active && !change.pending)
  const supported = capability.isSuccess && readCapabilities(capability.data).personalCapy === 3

  return { scope, capability, supported, changing: change.pending > 0 }
}

/** Whether this server saves a Captain's files to the person's Drive; an older one never says. */
export function useCapyFiles(scope: Scope) {
  const capability = useCapy<unknown>(scope, { kind: 'capabilities' })

  return capability.isSuccess && readCapabilities(capability.data).capyFiles === 1
}

/** The Captains chosen for the sidebar, read again so a lost one disappears. */
export function useChosenCaptains(scope: Scope, revision: string) {
  const session = `${scope.teamId}:${scope.userId}:${scope.epoch}:${revision}`
  const ids = useSyncExternalStore(subscribeCapyConnection, () => selectedCaptains(session))
  const op: ReadOp = { kind: 'capy-captains', pinned: [...ids], revision }
  const pins = useCapy<Catalog>(scope, op, ids.length > 0)
  const health = useCapyHealth(scope, op)

  return {
    session,
    ids,
    pins,
    health,
    visible: pins.isSuccess && pins.data.connected ? pins.data.chosen : [],
  }
}
