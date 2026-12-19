// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Switch } from '../../components/ui/Switch'
import { SettingsCard, SettingsRow } from '../voice/SettingsCard'

import { sky } from './copy.ts'
import { effectiveQuickSettings } from './quick-preferences.ts'

import type { SkybergaSettingsPatch, SkybergaSettingsState } from './bridge.ts'
import type { SkyKey } from './copy.ts'

type QuickToggle = 'ink' | 'instant' | 'voiceLocalOnly'

const CHILD_TOGGLES: readonly {
  key: QuickToggle
  label: SkyKey
  description: SkyKey
}[] = [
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
      'Clear drawings, pause, stop or cancel without a model. In Act mode, open a web address or an app. Other commands go to the AI model you chose, so they are not handled only on this computer.',
  },
  {
    key: 'voiceLocalOnly',
    label: 'Block Live mode',
    description:
      'Ends any active Skyberga Live session and prevents another from starting. Local transcription and wake word are not available yet.',
  },
]

/**
 * Skyberga Quick feature flags in Settings. Explains what changes and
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
    <div id="skyberga-quick">
      <SettingsCard
        title={sky('Skyberga Quick')}
        footer={sky('Turning off Skyberga above disables all of them right away.')}
      >
        <SettingsRow
          label={sky('Enable Skyberga Quick')}
          description={sky(
            'Unlocks local speed features below. Every option obeys the main switch, protected apps and single-use approval.',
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
    </div>
  )
}
