// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useContext } from 'react'

import { desktopFeatures } from '../../../../../packages/skyberga/src/release.ts'
import { watchSettingLabel } from '../../../../../packages/skyberga/src/watch-settings-copy.ts'
import { SettingsCard } from '../voice/SettingsCard'

import { sky, skyLanguage } from './copy.ts'
import { InstalledSettings } from './installed-settings.ts'
import { pcPanel } from './pc.ts'
import { QuickRows } from './QuickRows'
import { Shortcuts } from './Shortcuts'
import { SwitchRow } from './SwitchRow'

import type { SkybergaSettingsPatch, SkybergaSettingsState } from './bridge.ts'

/** What Skyberga can do, where it shows, and its shortcuts. */
export function GeneralSettings({
  settings,
  off,
  save,
}: {
  settings: SkybergaSettingsState
  off: boolean
  save: (patch: SkybergaSettingsPatch) => void
}) {
  const installed = useContext(InstalledSettings)

  return (
    <>
      <SettingsCard>
        <SwitchRow
          label={sky('Use Skyberga on this Mac')}
          description={
            pcPanel ? undefined : sky('Turns on the floating panel and the pointing shortcut.')
          }
          checked={settings.enabled}
          off={false}
          onChange={(enabled) => save({ enabled })}
        />
        {!pcPanel && (!installed || desktopFeatures.act) && (
          <SwitchRow
            label={sky('Allow the modes that act')}
            description={sky(
              'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.',
            )}
            checked={settings.allowAct}
            off={off}
            onChange={(allowAct) => save({ allowAct })}
          />
        )}
        {settings.menuBar !== undefined && (
          <SwitchRow
            label={sky('Show in the menu bar')}
            description={sky('What it is doing and its main choices, beside the clock.')}
            checked={settings.menuBar}
            off={off}
            onChange={(menuBar) => save({ menuBar })}
          />
        )}
        {!pcPanel && (
          <QuickRows
            only={['instant', 'ink', 'numbers']}
            settings={settings}
            disabled={off}
            onSave={save}
          />
        )}
        {settings.cornerBrowser !== undefined && (
          <SwitchRow
            label={sky('Corner browser')}
            checked={settings.cornerBrowser}
            off={off}
            onChange={(cornerBrowser) => save({ cornerBrowser })}
          />
        )}
        {settings.windowWatch !== undefined && (
          <SwitchRow
            label={watchSettingLabel(skyLanguage())}
            checked={settings.windowWatch}
            off={off}
            onChange={(windowWatch) => save({ windowWatch })}
          />
        )}
      </SettingsCard>
      <Shortcuts settings={settings} off={off} save={save} />
    </>
  )
}
