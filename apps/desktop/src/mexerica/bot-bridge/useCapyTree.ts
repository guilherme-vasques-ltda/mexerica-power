import { readCapabilities } from '../../../shared/mexerica/bot-bridge-capabilities'
import { useServerProjects } from '../projects/queries'

import { useCapyHealth } from './personal-capy-health'
import { useCapy } from './personal-capy-queries'
import { usePersonalCapyScope } from './usePersonalCapy'

import type { CapyTree } from './personal-capy-queries'

const none: never[] = []

/**
 * The person's Capy Captains placed under the team projects they can see (MEP-1940). The Tasks
 * tree draws them and the general Capy section leaves them out, so each appears once.
 */
export function useCapyTree(teamId: string, active = true) {
  const projects = useServerProjects(teamId)
  const wanted = active && projects.length > 0
  const { scope, capability, supported, changing } = usePersonalCapyScope(teamId, wanted)
  const offered = supported && readCapabilities(capability.data).capyProjects === 1
  const enabled = Boolean(wanted && scope && !changing && offered)
  const query = useCapy<CapyTree>(scope, { kind: 'capy-tree' }, enabled)
  const health = useCapyHealth(scope, { kind: 'capy-tree' })
  const data = enabled && query.isSuccess && query.data.connected ? query.data : null
  const visible = new Set(projects.map((project) => project.id))

  return {
    scope,
    projects,
    enabled,
    query,
    health,
    pending: enabled && query.isPending,
    revision: data?.revision,
    links: data?.links.filter((link) => visible.has(link.mexericaProject)) ?? none,
    captains: data?.captains.filter((captain) => visible.has(captain.mexericaProject)) ?? none,
  }
}
