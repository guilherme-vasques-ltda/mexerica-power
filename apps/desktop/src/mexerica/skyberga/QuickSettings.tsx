// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Switch } from '../../components/ui/Switch'
import { SettingsCard, SettingsRow } from '../voice/SettingsCard'

import { sky } from './copy.ts'
import { effectiveQuickSettings } from './quick-preferences.ts'

import type { SkybergaSettingsPatch, SkybergaSettingsState } from './bridge.ts'
import type { SkyKey } from './copy.ts'

type QuickToggle = 'ink' | 'instant' | 'voiceLocalOnly' | 'verify'

const CHILD_TOGGLES: readonly { key: QuickToggle; label: SkyKey; description: SkyKey }[] = [
  {
    key: 'ink',
    label: 'Draw on screen',
    description:
      'Lets Skyberga draw arrows, boxes, cards and ink over the target window. Visual only: it never clicks, types or opens links, and protected apps stay excluded.',
  },
  {
    key: 'instant',
    label: 'Instant commands',
    description:
      'Runs short local commands (scroll, tabs, zoom, find, open app or address, and exact label clicks on Mac) without calling a model. Navigation runs in Act mode and label clicks still ask approval.',
  },
  {
    key: 'voiceLocalOnly',
    label: 'Local voice only',
    description:
      'Keeps speech recognition on this Mac when voice is active. No audio leaves this Mac, and Live mode stays unavailable while this is on.',
  },
  {
    key: 'verify',
    label: 'Verify results',
    description:
      'Checks the screen and accessibility tree after an approved step before reporting done. Read-only: verification never sends extra clicks or keys.',
  },
]

/**
 * Skyberga Quick feature flags in Settings. Every switch starts off, explains what changes and
 * what stays protected, and yields to the master Skyberga switch.
 */
export function QuickSettings({
  settings,
  disabled,
  onSave,
}: {
  settings: SkybergaSettingsState
  disabled: boolean
  onSave: (patch: SkybergaSettingsPatch) => void
}) {
  const active = effectiveQuickSettings(settings)
  const childDisabled = disabled || !active.enabled

  return (
    <>
      <div id="skyberga-quick" />
      <SettingsCard
        title={sky('Skyberga Quick')}
        footer={sky(
          'Every Quick option starts off. Turning off Skyberga above disables all of them right away.',
        )}
      >
        <SettingsRow
          label={sky('Enable Skyberga Quick')}
          description={sky(
            'Unlocks local speed features below. Every option starts off and obeys the main switch, protected apps and single-use approval.',
          )}
          muted={disabled}
          control={
            <Switch
              checked={active.enabled}
              disabled={disabled}
              label={sky('Enable Skyberga Quick')}
              onChange={(next) => onSave({ quick: { enabled: next } })}
            />
          }
        />
        {CHILD_TOGGLES.map(({ key, label, description }) => (
          <SettingsRow
            key={key}
            label={sky(label)}
            description={sky(description)}
            muted={childDisabled}
            control={
              <Switch
                checked={active[key]}
                disabled={childDisabled}
                label={sky(label)}
                onChange={(next) => onSave({ quick: { [key]: next } })}
              />
            }
          />
        ))}
      </SettingsCard>
    </>
  )
}
