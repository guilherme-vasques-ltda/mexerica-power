import type { PlanOpening } from './PlanRuntimeCards'
import type { LocalEngine } from '../engine/contract'

/** Each part is its own page: the list, Add connection, one provider, one connection, one subscription. */
export type View =
  'list' | 'add' | 'connect' | { detail: string } | { pi: string } | { plan: PlanOpening }

type Profile = LocalEngine['profiles'][number]

/** The page a view shows; a connection that is gone, or keys switched off, falls back to the list. */
export function pageOf(view: View, profiles: readonly Profile[], enabled: boolean) {
  if (typeof view !== 'object') return { page: view === 'connect' && !enabled ? 'list' : view }
  if ('plan' in view) return { page: 'plan' as const }
  if ('pi' in view) return { page: 'pi' as const }
  const detail = profiles.find((row) => row.instanceId === view.detail)

  return detail ? { page: 'detail' as const, detail } : { page: 'list' as const }
}

export type ConnectAiProps = {
  teamId: string | undefined
  /** Inside a step that has its own heading: no title and no intro. */
  bare?: boolean
  showPlans?: boolean
  /** A card was just connected, as the runtime it added. */
  onConnected?: (runtimeId: string) => void
}
