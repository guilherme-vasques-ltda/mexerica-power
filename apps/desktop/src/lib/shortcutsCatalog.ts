// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/**
 * The keyboard shortcuts shown in the ⌘/ cheat sheet. Pure data (no React)
 * so node:test can validate every combo renders through comboParts. Combos
 * use the 'mod+key' notation from src/lib/platform.ts.
 */

import { t } from '../i18n/index.ts'
import { effortStepCombos } from '../mexerica/chat/effortStep.ts'
import {
  DEFAULT_COMPOSER_SEND_KEY_MODE,
  MOD_ENTER,
  composerNewlineKeys,
  composerSendKey,
} from '../mexerica/composer-send/mode.ts'
import { SEND_AND_NEXT_COMBO } from '../mexerica/quick-send/shortcuts.ts'

import { isMac } from './platform.ts'

import type { ComposerSendKeyMode } from '../mexerica/composer-send/mode.ts'

export type ShortcutEntry = {
  label: string
  /** One or more equivalent combos, each rendered as its own key cap group. */
  combos: string[]
  searchTerms?: string[]
  menuOnly?: boolean
}

export type ShortcutGroup = {
  title: string
  entries: ShortcutEntry[]
}

function sendShortcut(mode: ComposerSendKeyMode): ShortcutEntry {
  const combos = [composerSendKey(mode)]

  if (mode === 'enter-to-send') return { label: t('Send message'), combos }

  return {
    label: `${t('Send message')} / ${t('Approve')}`,
    combos,
    searchTerms: [t('Queue after this turn')],
  }
}

function sendNowShortcut(mode: ComposerSendKeyMode): ShortcutEntry {
  const searchTerms = [t('Queue after this turn'), t('Send into the running turn')]

  if (mode === 'enter-for-newline')
    return { label: t('Send now'), combos: [], menuOnly: true, searchTerms }

  return {
    label: `${t('Approve tool or plan, or send first queued message')} / ${t('Send now')}`,
    combos: [MOD_ENTER],
    searchTerms,
  }
}

export const getShortcutGroups = (
  mode: ComposerSendKeyMode = DEFAULT_COMPOSER_SEND_KEY_MODE,
  mac: boolean = isMac,
): ShortcutGroup[] => [
  {
    title: t('Tabs & windows'),
    entries: [
      { label: `${t('New Bot')} / ${t('New task')}`, combos: ['mod+n'] },
      { label: t('New window'), combos: ['mod+shift+n'] },
      { label: t('Split right'), combos: ['mod+d'] },
      { label: t('Split down'), combos: ['mod+shift+d'] },
      { label: t('New tab'), combos: ['mod+t'] },
      { label: t('Close tab'), combos: ['mod+w'] },
      { label: t('Reopen closed tab'), combos: ['mod+shift+t'] },
      {
        label: t('Previous / next tab'),
        combos: ['mod+shift+[', 'mod+shift+]'],
      },
      { label: t('Go to tab 1–8'), combos: ['mod+1'] },
      { label: t('Go to last tab'), combos: ['mod+9'] },
    ],
  },
  {
    title: t('App'),
    entries: [
      { label: t('Search Bots, tasks and people'), combos: ['mod+k'] },
      { label: t('Switch Bot or task'), combos: ['alt+up', 'alt+down'] },
      {
        label: t('Bot or task needing you'),
        combos: ['alt+shift+up', 'alt+shift+down'],
      },
      {
        label: t('Back / forward'),
        combos: mac ? ['mod+[', 'mod+]'] : ['alt+left', 'alt+right'],
      },
      { label: t('Settings'), combos: ['mod+,'] },
      { label: t('Team settings'), combos: ['mod+shift+,'] },
      {
        label: `${t('Bots')} / ${t('Tasks')} / ${t('Inbox')}`,
        combos: mac ? ['ctrl+1', 'ctrl+2', 'ctrl+3'] : ['alt+1', 'alt+2', 'alt+3'],
      },
      { label: t('Computers & runtimes'), combos: ['mod+shift+e'] },
      { label: t('Toggle sidebar'), combos: ['mod+b'] },
      { label: t('Toggle broadcast mode'), combos: ['mod+shift+b'] },
      { label: t('Toggle workspace panel'), combos: ['mod+j'] },
      { label: t('Next / previous area'), combos: ['F6', 'shift+F6'] },
      {
        label: t('Expand / restore workspace panel'),
        combos: ['mod+shift+enter'],
      },
      { label: t('Keyboard shortcuts'), combos: ['mod+/'] },
      { label: t('Zoom in / out'), combos: ['mod+plus', 'mod+minus'] },
      { label: t('Reset zoom'), combos: ['mod+0'] },
    ],
  },
  {
    title: t('Chat'),
    entries: [
      sendShortcut(mode),
      { label: t('New line'), combos: composerNewlineKeys(mode) },
      { label: t('Accept suggested prompt'), combos: ['tab'] },
      { label: t('Select effort'), combos: ['ctrl+shift+m'] },
      { label: t('Lower effort'), combos: [effortStepCombos(mac)[0]] },
      { label: t('Raise effort'), combos: [effortStepCombos(mac)[1]] },
      { label: t('Recall sent message'), combos: ['up', 'down'] },
      { label: t('Voice input'), combos: ['mod+shift+u'] },
      { label: t('Capture window'), combos: ['mod+shift+2'] },
      sendNowShortcut(mode),
      { label: t('Send and go to next pending'), combos: [SEND_AND_NEXT_COMBO] },
      { label: t('Deny tool'), combos: ['mod+backspace'] },
      { label: t('Pick option 1–9'), combos: ['mod+alt+1'] },
      { label: t('Stop response'), combos: ['esc'] },
      { label: t('Copy last reply'), combos: ['mod+alt+c'] },
      { label: t('Find in conversation'), combos: ['mod+f'] },
      { label: t('Scroll conversation'), combos: ['pageup', 'pagedown'] },
      { label: t('Toggle task summary or Bot details'), combos: ['mod+i'] },
    ],
  },
  {
    title: t('General'),
    entries: [
      { label: t('Close dialog or overlay'), combos: ['esc'] },
      { label: t('Sidebar row menu'), combos: ['shift+F10'] },
    ],
  },
]

export const SHORTCUT_GROUPS = getShortcutGroups()
