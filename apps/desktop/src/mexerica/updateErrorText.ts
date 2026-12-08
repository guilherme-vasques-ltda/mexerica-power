import { t } from '../i18n'

import type { UpdaterState } from '../types'

type UpdateError = Extract<UpdaterState, { kind: 'error' }>

/** What went wrong with an update, in words that match the cause. */
export function updateErrorText(state: UpdateError): string {
  switch (state.reason) {
    case 'offline':
      return t("Couldn't reach the update server. Check your connection and try again.")
    case 'feed':
      return t("The update information is invalid or isn't signed. Try again later.")
    case 'download':
      return t("The update couldn't be downloaded. Try again.")
    case 'install':
      return t("The update couldn't be installed. Restart to try again, or download the installer.")
    case undefined:
      return t("Couldn't check for updates. Check your connection and try again.")
  }
}
