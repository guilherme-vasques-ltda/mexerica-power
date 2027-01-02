// Skyberga in the menu bar of the Mac while it is on: what it is doing, and the few things a person
// wants from it without going to the app.
import { Menu, Tray } from 'electron'
import { aiChoiceWords } from '../../../../src/mexerica/skyberga/ai-choice-copy.ts'
import { BAR_LOCALES } from '../../../../src/mexerica/skyberga/copy.bar.ts'
import { activeLocaleCode } from '../../i18n.ts'
import { menuBarIcon } from './menu-bar-icon.ts'

import type { MenuItemConstructorOptions } from 'electron'
import type {
  PlanningAiView,
  PlanningPreference,
} from '../../../../../../packages/skyberga/src/planning-ai.ts'
import type { VoiceState } from '../../../../../../packages/skyberga/src/voice-state.ts'
import type { BarKey } from '../../../../src/mexerica/skyberga/copy.bar.ts'

export type MenuNow = {
  /** What it is doing, with a session open. */
  state: VoiceState['state'] | null
  /** As Electron writes it. */
  shortcut?: string
  /** Whether it answers to its name. */
  listens: boolean
  /** Known only with a session open. */
  ai?: PlanningAiView
}
export type MenuActs = {
  open: () => void
  stop: () => void
  listen: (on: boolean) => void
  ai: (preference: PlanningPreference) => void
  settings: () => void
  hide: () => void
  quit: () => void
}

const STATE: Record<VoiceState['state'], BarKey> = {
  asking: 'I need you',
  blocked: 'Permission missing',
  paused: 'Paused',
  speaking: 'Speaking',
  listening: 'Listening',
  understanding: 'Understanding',
  working: 'Working',
  'mic-off': 'Microphone off',
  sleeping: 'Sleeping',
  ready: 'Ready',
}

function say(key: BarKey) {
  const language = activeLocaleCode()

  return language === 'en' ? key : BAR_LOCALES[language][key]
}

export function menuItems(now: MenuNow, act: MenuActs): MenuItemConstructorOptions[] {
  const { state, shortcut, listens, ai } = now
  const words = aiChoiceWords(activeLocaleCode())
  const pick = (preference: PlanningPreference, label: string) =>
    ({
      type: 'radio',
      label,
      checked: ai?.preference === preference,
      click: () => act.ai(preference),
    }) as const

  return [
    ...(state
      ? [
          { label: say(STATE[state]), enabled: false },
          { label: say('Stop'), click: act.stop },
          { type: 'separator' } as const,
        ]
      : []),
    {
      label: say('Open Skyberga'),
      click: act.open,
      // Shown beside the words. The shortcut itself is heard everywhere, not by this menu.
      ...(shortcut && { accelerator: shortcut, registerAccelerator: false }),
    },
    { type: 'separator' },
    {
      type: 'checkbox',
      label: say('Listen when I call'),
      checked: listens,
      click: () => act.listen(!listens),
    },
    ...(ai
      ? [
          {
            label: words.label,
            submenu: [
              pick('fast', words.fast),
              pick('agent', words.agent),
              { type: 'separator' } as const,
              { label: `${words.active}: ${ai.effective.label ?? words.agent}`, enabled: false },
            ],
          },
        ]
      : []),
    { type: 'separator' },
    { label: say('Settings…'), click: act.settings },
    { label: say('Hide this icon'), click: act.hide },
    { type: 'separator' },
    { label: say('Turn off Skyberga'), click: act.quit },
  ]
}

/** `now` is null while the icon is not wanted: signed out, Skyberga off, or hidden by the person. */
export function createMenuBar(now: () => MenuNow | null, act: MenuActs) {
  let tray: Tray | null = null
  let shown: 'rest' | 'open' | null = null

  function dispose() {
    tray?.destroy()
    tray = null
    shown = null
  }

  return {
    refresh: () => {
      const at = now()

      if (!at) return dispose()
      const next = at.state ? 'open' : 'rest'

      if (!tray) {
        const made = new Tray(menuBarIcon(next))
        // Made at the click, so it never says what was true a moment ago.
        const open = () => {
          const current = now()

          if (current) made.popUpContextMenu(Menu.buildFromTemplate(menuItems(current, act)))
        }

        made.setToolTip('Skyberga')
        made.on('click', open)
        made.on('right-click', open)
        tray = made
      } else if (shown !== next) tray.setImage(menuBarIcon(next))
      shown = next
    },
    dispose,
  }
}
