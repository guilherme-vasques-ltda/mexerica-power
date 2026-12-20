// Boxes only on the instabox accounts teams connect (MEXERICA_BOX_TEAM_ACCOUNT_ONLY): instabox
// bills each team directly, so the deployment has no instabox key of its own, no free Box and
// no computer plan. Off by default, where Boxes work as upstream.

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { announcedBoxProviders } from '@/mexerica/box-drivers/providers'

/** Whether Boxes here live only on accounts the teams connected. */
export const boxTeamAccountOnly = (): boolean => config.box.teamAccountOnly

/** Refuses a Box with no team account where only team accounts may hold one. */
export function requireTeamAccount(accountId: string | undefined): void {
  if (boxTeamAccountOnly() && !accountId)
    throw new AppError(
      400,
      'instabox_account_required',
      "Connect your team's instabox account under Settings → Integrations, then create the computer on it.",
    )
}

/**
 * The device list's Box flags. Where only team accounts hold Boxes, `boxAvailable` (the
 * deployment's own account) stays false, so clients that predate the flag offer no plan, free
 * Box or Upgrade, and `boxTeamAccountOnly` tells newer ones to offer the team's accounts.
 * `boxProviders` names each provider and what its machines can do; older clients ignore it.
 */
export function boxListFlags(available: boolean) {
  const boxProviders = announcedBoxProviders(available)

  return boxTeamAccountOnly()
    ? { boxAvailable: false, boxTeamAccountOnly: available, boxProviders }
    : { boxAvailable: available, boxProviders }
}
