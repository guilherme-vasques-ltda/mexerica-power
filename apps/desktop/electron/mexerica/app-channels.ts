// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { mexericaCoreAppChannels } from './app-channels-core'
import { mexericaExtraAppChannels } from './app-channels-extra'

/** The app-level IPC channels Mexerica adds to the Desktop main process. */
export const mexericaAppChannels = {
  ...mexericaCoreAppChannels,
  ...mexericaExtraAppChannels,
}
