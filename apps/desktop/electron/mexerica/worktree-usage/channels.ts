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

      if (!('id' in input)) throw new Error('Invalid project request')

      return {
        bytes: await meter.folder(store.directory, store.get(requireUuid(input.id)), stopped),
      }
    },
  ),
}
