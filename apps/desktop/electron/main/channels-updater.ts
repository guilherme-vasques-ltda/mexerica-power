// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { onDefaultServer } from '../mexerica/default-server'
import { autoRestartSupported } from '../mexerica/restart-into-update'

import { readAutoInstall, writeAutoInstall } from './auto-update-electron'
import { checkForUpdates, getUpdaterState, installUpdate } from './updater'

/** The app's own updates: status, a check, the restart, and installing by itself when idle. */
export const updaterChannels = {
  'updater:getState': () => getUpdaterState(),
  'updater:check': () => checkForUpdates(),
  'updater:install': () => installUpdate(),
  'updater:getAutoInstall': () => ({
    ...readAutoInstall(),
    supported: autoRestartSupported(),
    // Updates follow the default server only, so with another the page offers no check.
    checks: onDefaultServer(),
  }),
  'updater:setAutoInstall': (_e: unknown, value: unknown) => writeAutoInstall(value),
}
