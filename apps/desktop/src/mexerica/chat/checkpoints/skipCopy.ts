// What each reason and lock says on screen (MEP-1305).
import { locale, t } from '../../../i18n'

import type {
  UndoBlock,
  UndoChange,
  UndoItem,
  UndoReason,
} from '../../../../shared/mexerica/turn-undo-screen'

const REASONS: Record<Exclude<UndoReason, 'changed_later_turn'>, () => string> = {
  changed_outside: () => t('Changed after the round.'),
  overlapped: () => t('Another conversation was also changing this folder at the same time.'),
  too_big: () => t('Too big to keep (over 5 MB).'),
  no_copy: () => t('There was no time to keep the earlier version.'),
  no_room: () => t('There was no room set aside to keep the earlier version.'),
  link_or_special: () => t('Shortcut or special file. It is not put back.'),
  hardlink: () => t('File linked to another place. It is not kept or put back.'),
  path_taken: () => t('Another file is already in this place.'),
  folder_changed: () => t('The folder moved or was replaced.'),
  copy_damaged: () => t('The kept version is damaged.'),
  in_use: () => t('It is open in another program. Close it and try again.'),
  no_permission: () => t('No permission to change this file.'),
  disk_full: () => t('Disk full. Free up space and try again.'),
  expired: () => t('The kept version was over 7 days old and was erased.'),
  too_many: () => t('The round changed too many files.'),
  bot_resumed: () => t('The Bot went back to work.'),
  no_trash: () => t('There is no Trash on this system.'),
}

const clock = (at: number) =>
  new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(at)

/** Why this file is not put back, in a sentence. */
export function reasonText(item: Pick<UndoItem, 'reason' | 'laterAt'>): string {
  if (!item.reason) return ''
  if (item.reason === 'changed_later_turn')
    return item.laterAt
      ? t('Changed in a later round ({time}). Undo that one first.', { time: clock(item.laterAt) })
      : t('Changed after the round.')

  return REASONS[item.reason]()
}

/** Why nothing may be undone now. */
export function blockText(block: UndoBlock): string {
  if (block === 'active')
    return t('A Bot on this computer is still working. Wait for it to finish.')
  if (block === 'unknown')
    return t('Cannot check whether a Bot is working right now. Try again in a moment.')
  if (block === 'undoing') return t('Undoing…')

  return t('Keeping file versions is off in Settings › Security.')
}

export function changeText(change: UndoChange): string {
  if (change === 'created') return t('Created by the round')
  if (change === 'deleted') return t('Deleted by the round')

  return t('Changed by the round')
}

/** "1 file" or "N files". */
export const filesText = (count: number) =>
  count === 1 ? t('1 file') : t('{count} files', { count })
