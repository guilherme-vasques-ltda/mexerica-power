// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isWindows } from '../../lib/platform'
import { SettingsCard, SettingsRow } from '../voice/SettingsCard'
import { sky } from './copy.ts'
import { ShortcutKeys, ShortcutRecorder } from './ShortcutRecorder'
import type { SkybergaSettingsPatch, SkybergaSettingsState } from './bridge.ts'

export function Shortcuts({
  settings,
  off,
  save,
}: {
  settings: SkybergaSettingsState
  off: boolean
  save: (patch: SkybergaSettingsPatch) => void
}) {
  const point = { combo: settings.shortcuts.pointAndAsk, name: sky('Point and Ask') }
  const focus = { combo: settings.shortcuts.focusHud, name: sky('Bring focus to Skyberga') }

  return (
    <SettingsCard
      title={sky('Shortcuts')}
      footer={
        isWindows
          ? undefined
          : sky('Combinations with Control + Option are not accepted: they belong to VoiceOver.')
      }
    >
      {!isWindows && (
        <SettingsRow
          label={point.name}
          description={sky('Hold the keys and click what you want, or drag over an area.')}
          muted={off}
          control={
            <ShortcutRecorder
              {...point}
              others={[focus]}
              disabled={off}
              onSave={(combo) => save({ shortcuts: { pointAndAsk: combo } })}
            />
          }
        />
      )}
      <SettingsRow
        label={focus.name}
        description={
          isWindows
            ? undefined
            : sky('Puts the keyboard in the panel: on the approval card, if there is one.')
        }
        muted={off}
        control={
          <ShortcutRecorder
            {...focus}
            others={isWindows ? [] : [point]}
            disabled={off}
            onSave={(combo) => save({ shortcuts: { focusHud: combo } })}
          />
        }
      />
      <SettingsRow
        label={sky('Pause everything')}
        description={sky('Esc twice, from any app. This one is fixed.')}
        muted={off}
        control={
          <span className="flex items-center gap-2">
            <ShortcutKeys combo="esc" />
            <ShortcutKeys combo="esc" />
          </span>
        }
      />
    </SettingsCard>
  )
}
