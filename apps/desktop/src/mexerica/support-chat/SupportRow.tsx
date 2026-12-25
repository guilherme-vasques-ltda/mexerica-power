import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { useSupportChatReady, useSupportTickets } from './queries'
import { NewAnswer } from './SupportPage'

/** Support in Settings → Help; nothing on a server without the support chat. */
export function SupportRow({
  userId,
  className,
  focused,
  onOpen,
}: {
  userId: string
  className: string
  /** The person just came back from it. */
  focused: boolean
  onOpen: () => void
}) {
  const ready = useSupportChatReady(userId)
  const { data } = useSupportTickets(userId, ready)

  if (!ready) return null

  return (
    <div className={className}>
      <span className="flex items-center gap-2 text-[13px] text-main">
        {t('Support|support chat')}
        {data?.some((row) => row.unread) && <NewAnswer />}
      </span>
      <Button autoFocus={focused} size="sm" variant="secondary" onClick={onOpen}>
        {t('Open|support chat')}
      </Button>
    </div>
  )
}
