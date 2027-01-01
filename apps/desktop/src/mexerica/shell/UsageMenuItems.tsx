import { PlanMenuItem } from './PlanMenuItem'
import { ResourceUseMenuItem } from './ResourceUseMenuItem'
import { StatsMenuItem } from './StatsMenuItem'

import type { AppRailProps } from './AppRail'

/** The pages under Usage in the profile menu. */
export function UsageMenuItems({
  stats,
  resourceMonitor,
}: Pick<AppRailProps, 'stats' | 'resourceMonitor'>) {
  return (
    <>
      {stats && <PlanMenuItem />}
      {stats && <StatsMenuItem onSelect={stats.onSelect} />}
      {resourceMonitor && <ResourceUseMenuItem onOpen={resourceMonitor.onOpen} />}
    </>
  )
}
