import { SquareCheck } from 'lucide-react'
import { useCallback, useMemo } from 'react'

import { SidebarNavIcon } from '../../components/SidebarNavItem'
import { ProviderMark } from '../plugins/ProviderMark'

import { withProjectSources } from './capy-project-rows'
import { CapyCrew } from './PersonalCapyCrew'
import { useCapyTree } from './useCapyTree'
import '../plugins/plugins.css'

import type { Item } from '../../components/sidebar/types'
import type { ProjectSource } from './capy-project-rows'

/** The linked Capy Captains inside their team projects in Tasks. */
export function useCapyProjectRows(
  teamId: string,
  toggleGroup: (section: { title: string }) => void,
) {
  const { scope, revision, captains, health } = useCapyTree(teamId)
  const sources = useMemo<ProjectSource[]>(() => {
    const rows = new Map<string, Omit<Item, 'parentKey'>[]>()

    if (scope && revision)
      for (const captain of captains) {
        const list = rows.get(captain.mexericaProject) ?? []

        list.push({
          key: `mexerica-capy:${captain.id}`,
          label: captain.name || 'Capy',
          enabled: false,
          project: true,
          node: <CapyCrew scope={scope} captain={captain} revision={revision} health={health} />,
        })
        rows.set(captain.mexericaProject, list)
      }
    const icon = (
      <span className="inline-flex size-4 items-center justify-center [&_.plugin-provider-mark]:size-4 [&_.plugin-provider-mark]:basis-4">
        <ProviderMark provider="capy" decorative />
      </span>
    )

    return [{ id: 'capy', label: 'Capy', icon, rows }]
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scope is rebuilt on every render
  }, [
    captains,
    health,
    revision,
    scope?.teamId,
    scope?.userId,
    scope?.epoch,
    scope?.connectionVersion,
  ])

  return useCallback(
    (items: Item[]) =>
      withProjectSources(
        items,
        sources,
        { label: 'Mexerica', icon: <SidebarNavIcon icon={SquareCheck} /> },
        (key) => toggleGroup({ title: key }),
      ),
    [sources, toggleGroup],
  )
}
