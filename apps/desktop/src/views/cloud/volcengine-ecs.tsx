import { EcsInstancesView } from './aliyun-ecs'

import type { ResourceListLoader } from '../../lib/resourceListCache'
import type { VolcengineEcsInstance } from '../../types'
import type { CommonProps } from './shared'

function volcengineStateClass(state: string): string {
  if (state === 'RUNNING') return 'text-status-success'
  if (state === 'STOPPED') return 'text-error'

  return /CREATING|STARTING|STOPPING|REBOOTING/.test(state)
    ? 'text-status-warning'
    : 'text-secondary'
}

export function VolcengineEcsInstancesView(
  props: CommonProps & { loader: ResourceListLoader<VolcengineEcsInstance> },
) {
  return (
    <EcsInstancesView
      {...props}
      storageKey="volcengine.ecs-instances"
      stateClass={volcengineStateClass}
    />
  )
}
