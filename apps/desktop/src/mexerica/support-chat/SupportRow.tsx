import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { useSupportChatReady, useSupportTickets } from './queries'
import { NewAnswer, SupportChat } from './SupportChat'

/** Support in Settings → Help; nothing on a server without the support chat. */
export function SupportRow({ userId, className }: { userId: string; className: string }) {
  const [open, setOpen] = useState(false)
  const ready = useSupportChatReady(userId)
  const { data } = useSupportTickets(userId, ready)

  if (!ready) return null

  return (
    <div className={className}>
      <span className="flex items-center gap-2 text-[13px] text-main">
        {t('Support|support chat')}
        {data?.some((row) => row.unread) && <NewAnswer />}
      </span>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        {t('Open|support chat')}
      </Button>
      {open && <SupportChat userId={userId} onClose={() => setOpen(false)} />}
    </div>
  )
}
