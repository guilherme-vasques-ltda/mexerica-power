// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import * as electron from 'electron'
import { isVoiceConnectionConfig } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { authSession } from '../../../auth-session.ts'
import { createVoiceVault } from './voice-vault.ts'
import { voiceVaultApi } from './voice-vault-api.ts'
import { openVoiceMedia } from './voice-media-window.ts'
import type {
  VoiceConnectionAvailability,
  VoiceConnectionScope,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { createDesktopSession } from '../../mexerica/skyberga/desktop-session.ts'
import type { WebContents } from 'electron'
import type { createLiveController } from './live-controller.ts'
import type { AccountContext } from '../../../auth-session.ts'

type Core = NonNullable<ReturnType<typeof createDesktopSession>>
type Live = ReturnType<typeof createLiveController>

export function desktopVoiceVault(core: Core, live: () => Live) {
  const { BrowserWindow, powerMonitor } = electron
  let availability:
    { auth: AccountContext; teamId: string; value: VoiceConnectionAvailability } | undefined
  const voice = createVoiceVault({
    identity() {
      const binding = core.active()
      const auth = authSession.context()

      return binding && auth.token && binding.userId === auth.userId
        ? { auth, teamId: binding.teamId }
        : null
    },
    admits: (scope, config) => live().admitsVoiceOffer(scope, config),
    streamMatches: (grant, config) => core.current(grant) && live().voiceStreamFor(grant, config),
    async requestMicrophone() {
      const preferences = electron.systemPreferences
      const status = preferences?.getMediaAccessStatus('microphone')

      return status === 'not-determined'
        ? preferences.askForMediaAccess('microphone')
        : status !== 'denied' && status !== 'restricted'
    },
    media: openVoiceMedia,
  })
  const powerChanged = () => {
    availability = undefined
    voice.invalidate(true)
    if (isVoiceConnectionConfig(live().snapshot()?.config)) live().suspend('user_interrupted')
  }

  powerMonitor?.on('suspend', powerChanged)
  powerMonitor?.on('resume', powerChanged)

  const offAuth = authSession.subscribe(() => {
    availability = undefined
    voice.invalidate()
  })

  return {
    connect: voice.connect,
    prepare: (scope: VoiceConnectionScope) => voice.prepare(scope, core.values().liveConfig),
    authorize: voice.authorize,
    invalidate: voice.invalidate,
    availability: async (
      sender: WebContents,
      refresh: boolean,
    ): Promise<VoiceConnectionAvailability> => {
      const auth = authSession.context()
      const win = BrowserWindow.fromWebContents(sender)

      if (!auth.userId || !auth.token) return 'not_authorized'
      const teamId = (win && core.teamOf(win)) ?? core.active()?.teamId

      if (!teamId) return 'unavailable'
      if (!refresh)
        return availability?.auth === auth && availability.teamId === teamId
          ? availability.value
          : 'unavailable'
      const value = await voiceVaultApi({ auth, teamId }).availability()

      if (!auth.signal.aborted) availability = { auth, teamId, value }

      return value
    },
    dispose() {
      powerMonitor?.off('suspend', powerChanged)
      powerMonitor?.off('resume', powerChanged)
      offAuth()
      voice.invalidate()
    },
  }
}
