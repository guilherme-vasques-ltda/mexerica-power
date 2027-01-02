import { Lock } from 'lucide-react'

import { SettingsCard, SettingsRow } from '../voice/SettingsCard'

import { sky } from './copy.ts'
import { ProtectedApps } from './ProtectedApps'
import { QuickRows } from './QuickRows'
import { SwitchRow } from './SwitchRow'

import type { ProtectedApp, SkybergaSettingsPatch, SkybergaSettingsState } from './bridge.ts'

/** What no switch turns off. */
function AlwaysOn() {
  return (
    <span className="flex items-center gap-1.5 text-[12px] text-secondary">
      <Lock aria-hidden size={13} />
      {sky('Always on')}
    </span>
  )
}

/** What Skyberga does not see, and when it asks before doing. */
export function PrivacySettings({
  settings,
  off,
  save,
  onPick,
}: {
  settings: SkybergaSettingsState
  off: boolean
  save: (patch: SkybergaSettingsPatch) => void
  onPick: () => Promise<ProtectedApp | null>
}) {
  return (
    <>
      <SettingsCard>
        <SettingsRow
          label={sky('Ask before sending, paying or deleting')}
          description={sky(
            'On a website it may not recognize every button that pays. Keep an eye on your purchases.',
          )}
          control={<AlwaysOn />}
        />
        <SettingsRow label={sky('Stop at password fields')} control={<AlwaysOn />} />
        {settings.seesWindow !== undefined && (
          <SwitchRow
            label={sky('Send a picture of the window to the AI')}
            description={sky(
              'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.',
            )}
            checked={settings.seesWindow}
            off={off}
            onChange={(seesWindow) => save({ seesWindow })}
          />
        )}
        <QuickRows only={['voiceLocalOnly']} settings={settings} disabled={off} onSave={save} />
      </SettingsCard>
      <div id="skyberga-protectedApps">
        <SettingsCard
          title={sky('Protected apps')}
          footer={sky(
            'In these apps Skyberga does not read the screen, point or act, in any mode.',
          )}
          also={[...settings.mandatoryApps, ...settings.userApps].map((app) => app.name)}
        >
          <ProtectedApps
            mandatory={settings.mandatoryApps}
            userApps={settings.userApps}
            disabled={off}
            onPick={onPick}
            onChange={(userApps) => save({ userApps })}
          />
        </SettingsCard>
      </div>
    </>
  )
}
