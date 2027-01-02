// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Fragment, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { Switch } from '../../components/ui/Switch'
import { SettingsCard, SettingsRow } from '../voice/SettingsCard'

import { sky } from './copy.ts'
import { effectiveQuickSettings, wordsOf } from './quick-preferences.ts'

import type { SkybergaSettingsPatch, SkybergaSettingsState } from './bridge.ts'
import type { SkyKey } from './copy.ts'

type QuickToggle =
  | 'ink'
  | 'instant'
  | 'numbers'
  | 'saved'
  | 'voiceLocal'
  | 'voiceContinuous'
  | 'quietMusic'
  | 'spokenReply'
  | 'voiceLocalOnly'

const NEEDS_VOICE = new Set<QuickToggle>(['voiceContinuous', 'quietMusic', 'spokenReply'])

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
    key: 'numbers',
    label: 'Numbers to choose by',
    description:
      'Say “show numbers”, or use the button, to put a number on each button, field and link of the window in front, then say or type the number. Mac only.',
  },
  {
    key: 'saved',
    label: 'Saved requests',
    description:
      'Keeps a request under a name and does it again when you say that name, without AI. It keeps only simple steps, and never a password. If a button changed its name, AI looks for it.',
  },
  {
    key: 'voiceLocal',
    label: 'Voice on this Mac',
    description:
      'The microphone in the panel understands you on this Mac, and the sound never leaves it. In English and Portuguese, short commands such as opening a site or an app, scrolling and changing tabs happen right away. Off, it uses the voice from Settings › Voice.',
  },
  {
    key: 'voiceContinuous',
    label: 'Answer when I say “Skyberga”',
    description:
      'Keeps the microphone open while the Skyberga panel is open, and what you say after “Skyberga” or “Hey Berga” is sent right away. While Skyberga is doing steps, with the app in English or Portuguese, “stop” or “pause” alone pauses it. Anything else is thrown away on this Mac. Any voice near the Mac counts, even one in a video.',
  },
  {
    key: 'spokenReply',
    label: 'Answer out loud',
    description:
      'When you ask by voice, Skyberga also says the answer with a voice of this Mac. Press the microphone to cut it short. The answer is always in writing too.',
  },
  {
    key: 'quietMusic',
    label: 'Lower the sound while I talk',
    description:
      'Music and videos get quieter while Skyberga listens to your request, and go back right after.',
  },
  {
    key: 'voiceLocalOnly',
    label: 'Block Live mode',
    description:
      'Ends any active Skyberga Live session and prevents another from starting. Voice on this Mac keeps working.',
  },
]

function WordsRow({
  words,
  disabled,
  onSave,
}: {
  words: readonly string[]
  disabled: boolean
  onSave: (words: string[]) => void
}) {
  const saved = words.join(', ')
  const [draft, setDraft] = useState<string | null>(null)
  const save = () => {
    if (draft === null) return
    const next = wordsOf(draft)

    setDraft(null)
    if (next.join(', ') !== saved) onSave(next)
  }

  return (
    <SettingsRow
      label={sky('Words you say often')}
      description={sky(
        'Names of people, places and projects, separated by commas. They help this Mac write them right when you talk, and they never leave it.',
      )}
      muted={disabled}
      control={
        draft === null && (
          <Button
            size="xs"
            variant="secondary"
            disabled={disabled}
            aria-label={`${sky('Change')}: ${sky('Words you say often')}`}
            onClick={() => setDraft(saved)}
          >
            {sky('Change')}
          </Button>
        )
      }
    >
      {draft !== null ? (
        <input
          autoFocus
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          aria-label={sky('Words you say often')}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) save()
          }}
          className={`${fieldClass} h-8`}
        />
      ) : (
        saved && <p className="text-[12px] break-words text-secondary">{saved}</p>
      )}
    </SettingsRow>
  )
}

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
  const off = (key: QuickToggle) => childDisabled || (NEEDS_VOICE.has(key) && !active.voiceLocal)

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
          <Fragment key={key}>
            <SettingsRow
              label={sky(label)}
              description={sky(description)}
              muted={off(key)}
              control={
                <Switch
                  checked={active[key]}
                  disabled={off(key)}
                  label={sky(label)}
                  onChange={(next) => onSave({ quick: { [key]: next } })}
                />
              }
            />
            {key === 'numbers' && settings.seesWindow !== undefined && (
              <SettingsRow
                label={sky('Send a picture of the window to the AI')}
                description={sky(
                  'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.',
                )}
                muted={disabled}
                control={
                  <Switch
                    checked={settings.seesWindow}
                    disabled={disabled}
                    label={sky('Send a picture of the window to the AI')}
                    onChange={(seesWindow) => onSave({ seesWindow })}
                  />
                }
              />
            )}
          </Fragment>
        ))}
        <WordsRow
          words={active.words}
          disabled={childDisabled || !active.voiceLocal}
          onSave={(words) => onSave({ quick: { words } })}
        />
      </SettingsCard>
    </div>
  )
}
