import { Eye } from 'lucide-react'

import { t } from '../../i18n'

/** Who can read a chat with a guest Bot, said before one is added and beside its name after. */
export const guestReaderText = () =>
  t('The Bot’s owner can read what is posted in this chat while the Bot is in it.')

/** Shown before a teammate's Bot is added, while one is picked. */
export function GuestNotice() {
  return (
    <div
      role="status"
      data-guest-notice=""
      className="flex items-start gap-2 rounded-lg border border-line-control/60 bg-surface-muted px-2.5 py-2"
    >
      <Eye aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" strokeWidth={2} />
      <div className="min-w-0 space-y-1 text-[12px] leading-snug">
        <p className="font-medium text-main">{guestReaderText()}</p>
        <p className="text-secondary">
          {t('Here it only replies and reacts, without its owner’s accounts, files or tools.')}
        </p>
      </div>
    </div>
  )
}
