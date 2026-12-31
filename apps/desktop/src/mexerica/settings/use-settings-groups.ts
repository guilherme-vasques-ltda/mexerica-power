// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { settingsNavGroups } from '../../views/settings/settingsNav'
import { withManagementSettings } from '../admin/settings-nav'
import { useAdminAccess } from '../admin/use-admin'
import { useBergaEnabled } from '../berga/queries'
import { keepsBotData } from '../bot-data/available'
import { withConnectAiSettings } from '../connect-ai/settings-nav'
import { offeredHere } from '../computer/here'
import { useConnectedAppsOffered } from '../connected-apps/query'
import { withDeviceAppsSettings } from '../device-apps/settings-nav'
import { useDriveEnabled } from '../drive/useDriveEnabled'
import { useStorageCapabilities } from '../files/use-bot-files'
import { useNoticeSilence } from '../notice-silence/useNoticeSilence'
import { withOutsideCheckSettings } from '../outside-check/settings-nav'
import { useOutsideCheckOffer } from '../outside-check/use-outside-check'
import { useProjectManagementEnabled } from '../projects/queries'
import { withReactionSettings } from '../reactions/settings-nav'
import { useReactionCapabilities } from '../reactions/state'
import { withImageSettings } from '../images/settings-nav'
import { useImageOffer } from '../images/use-images'
import { withResearchSettings } from '../research/settings-nav'
import { useResearchOffer } from '../research/use-research'
import { useVoiceSettingsNav } from '../voice/use-voice'

import { unifiedSettingsGroups } from './catalog'

import type { SettingsNavGroup } from '../../views/settings/settingsNav'

/** The one Settings list: the old User and Team settings, Mexerica's sections, what this server offers. */
export function useSettingsGroups(userId: string, teamId: string | undefined): SettingsNavGroup[] {
  const base = [...settingsNavGroups('user'), ...settingsNavGroups('team')]
  const offered = withManagementSettings(
    withDeviceAppsSettings(
      withConnectAiSettings(
        withOutsideCheckSettings(
          withImageSettings(
            withResearchSettings(
              withReactionSettings(useVoiceSettingsNav(base, userId), useReactionCapabilities()),
              Boolean(useResearchOffer(userId)),
            ),
            Boolean(useImageOffer(userId)),
          ),
          Boolean(useOutsideCheckOffer(userId)),
        ),
      ),
    ),
    useAdminAccess(),
  )
  const berga = useBergaEnabled(teamId)
  const files = useStorageCapabilities()
  const wiki = useDriveEnabled(Boolean(teamId))
  const connectedApps = useConnectedAppsOffered(userId)
  const silence = useNoticeSilence().data?.supported === true
  const projects = useProjectManagementEnabled(teamId)

  const groups = unifiedSettingsGroups(offered, {
    berga,
    files: keepsBotData() || files.quota || Boolean(files.move),
    pages: files.pages === true,
    projects,
    wiki,
    connectedApps,
    teamChatSettings: Boolean(teamId),
    silence,
  })

  return groups.map((group) => ({
    ...group,
    items: group.items.filter((item) => offeredHere(item.key)),
  }))
}
