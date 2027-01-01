// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { mexericaCoreAppChannels } from './app-channels-core'
import { mexericaExtraAppChannels } from './app-channels-extra'
import { localDictationChannels } from './local-dictation/channels'

/** The app-level IPC channels Mexerica adds to the Desktop main process. */
export const mexericaAppChannels = {
  ...mexericaCoreAppChannels,
  ...mexericaExtraAppChannels,
  // The browser has no engine, so this table stays out of the two above, which it shares.
  ...localDictationChannels,
}
