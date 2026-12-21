// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { handler } from '../../main/project-workspace-ipc.ts'
import { requireUuid } from '../../project-workspaces/paths.ts'

import { UsageMeter } from './usage.ts'

const meter = new UsageMeter()

export const projectUsageChannels = {
  'project-workspaces:usage': handler(
    'project-workspaces:usage',
    async ({ store, guard }, input) => {
      const stopped = () => {
        try {
          guard()

          return false
        } catch {
          return true
        }
      }
      const single = 'id' in input ? input.id : undefined
      const group = 'setId' in input ? input.setId : undefined

      if ((single === undefined) === (group === undefined))
        throw new Error('Invalid project request')
      if (single !== undefined)
        return {
          bytes: await meter.folder(store.directory, store.get(requireUuid(single)), stopped),
        }
      const set = store.getSet(requireUuid(group))
      const ids = new Set(set.members.map((member) => member.id))
      const members = store.registry.read().worktrees.filter((record) => ids.has(record.id))

      return { bytes: await meter.members(store.directory, members, stopped) }
    },
  ),
}
