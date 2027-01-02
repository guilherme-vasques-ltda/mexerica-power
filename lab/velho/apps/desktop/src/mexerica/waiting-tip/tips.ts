// The tips a long wait may show (MEP-1776). Each one names a control with the same words the
// control is drawn with, so a rename carries into the tip; tips.test.ts fails when it is gone.
import { t } from '../../i18n/index.ts'
import { comboText } from '../../lib/platform.ts'

export type TipId =
  'shortcuts' | 'palette' | 'snooze' | 'activity' | 'copy' | 'quote' | 'rewind' | 'undo' | 'reply'

export type WaitingTip = {
  id: TipId
  /** The controls the tip names, each with the file that draws it. */
  controls: readonly { name: () => string; drawnIn: string }[]
  /** The keys the tip teaches, and the line of the shortcuts sheet that lists them. */
  shortcut?: { combo: string; listedAs: () => string }
  text: (names: string[], keys: string) => string
}

export const WAITING_TIPS: readonly WaitingTip[] = [
  {
    id: 'shortcuts',
    controls: [
      { name: () => t('Keyboard shortcuts'), drawnIn: 'components/ShortcutsHelpModal.tsx' },
    ],
    shortcut: { combo: 'mod+/', listedAs: () => t('Keyboard shortcuts') },
    text: ([name], keys) =>
      t('Press {keys} to open “{name}” and search by action or key.', { keys, name }),
  },
  {
    id: 'palette',
    controls: [
      { name: () => t('Search Bots, tasks and people'), drawnIn: 'lib/shortcutsCatalog.ts' },
    ],
    shortcut: { combo: 'mod+k', listedAs: () => t('Search Bots, tasks and people') },
    text: ([name], keys) => t('Press {keys} for “{name}” from any screen.', { keys, name }),
  },
  {
    id: 'snooze',
    controls: [
      { name: () => t('Snooze'), drawnIn: 'views/inbox/SnoozeMenu.tsx' },
      { name: () => t('Inbox'), drawnIn: 'lib/teamOverviewNav.ts' },
    ],
    text: ([name, place]) =>
      t('In the {place}, “{name}” puts a question away until the time you pick.', { place, name }),
  },
  {
    id: 'activity',
    controls: [
      {
        name: () => t('Technical activity'),
        drawnIn: 'mexerica/settings/ActivityDetailPreference.tsx',
      },
      { name: () => t('Appearance'), drawnIn: 'views/settings/settingsNav.ts' },
    ],
    text: ([name, place]) =>
      t('In Settings, under {place}, “{name}” sets how much of the Bot’s work you see.', {
        place,
        name,
      }),
  },
  {
    id: 'copy',
    controls: [
      { name: () => t('Copy response'), drawnIn: 'components/agent/panel/messageActions.tsx' },
    ],
    shortcut: { combo: 'mod+alt+c', listedAs: () => t('Copy last reply') },
    text: ([name], keys) => t('When the reply arrives, press {keys} for “{name}”.', { keys, name }),
  },
  {
    id: 'quote',
    controls: [{ name: () => t('Quote'), drawnIn: 'mexerica/chat-quote/QuotePopover.tsx' }],
    text: ([name]) =>
      t('Select part of a message and choose “{name}” to ask about just that part.', { name }),
  },
  {
    id: 'rewind',
    controls: [
      { name: () => t('Rewind to here'), drawnIn: 'mexerica/chat/rewind/RewindButton.tsx' },
    ],
    text: ([name]) =>
      t('When the reply ends, “{name}” under an earlier reply takes the conversation back to it.', {
        name,
      }),
  },
  {
    id: 'undo',
    controls: [{ name: () => t('Undo'), drawnIn: 'mexerica/chat/checkpoints/ChangesCard.tsx' }],
    text: ([name]) => t('“{name}” under a reply that changed files puts them back.', { name }),
  },
  {
    id: 'reply',
    controls: [{ name: () => t('Reply'), drawnIn: 'components/channels/postMenu.ts' }],
    text: ([name]) => t('Right-click a message and choose “{name}” to answer that one.', { name }),
  },
]

export function tipText(tip: WaitingTip): string {
  return tip.text(
    tip.controls.map((control) => control.name()),
    tip.shortcut ? comboText(tip.shortcut.combo) : '',
  )
}
