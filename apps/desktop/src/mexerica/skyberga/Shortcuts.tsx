// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { pcPanel } from './pc.ts'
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
  // On the Mac the same keys also open it.
  const focus = {
    combo: settings.shortcuts.focusHud,
    name: sky(pcPanel ? 'Bring focus to Skyberga' : 'Open Skyberga'),
  }

  return (
    <SettingsCard
      title={sky('Shortcuts')}
      footer={
        pcPanel
          ? undefined
          : sky('Combinations with Control + Option are not accepted: they belong to VoiceOver.')
      }
    >
      {!pcPanel && (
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
          pcPanel
            ? undefined
            : sky(
                'Opens the pill, ready to write. With a question waiting, it goes to the question.',
              )
        }
        muted={off}
        control={
          <ShortcutRecorder
            {...focus}
            others={pcPanel ? [] : [point]}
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
