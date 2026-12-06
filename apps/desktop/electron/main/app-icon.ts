// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { app } from 'electron'

import { isDev } from './env.ts'

export {
  applyAppIcon,
  appIconPath as appIconFile,
  readAppIcon,
  setAppIcon,
} from './mexerica/app-icon.ts'

/** Shows the number of unread Bots, unread Tasks and open Inbox items on the Dock tile. */
export function setDockBadge(count: unknown) {
  if (process.platform !== 'darwin') return
  // A dev build keeps its instance label while nothing is unread.
  const idle = process.env.ATLAS_WT_BADGE || (isDev ? process.env.ATLAS_DEV_SUFFIX : '')

  app.dock?.setBadge(
    Number.isSafeInteger(count) && Number(count) > 0 ? String(count) : (idle ?? ''),
  )
}
