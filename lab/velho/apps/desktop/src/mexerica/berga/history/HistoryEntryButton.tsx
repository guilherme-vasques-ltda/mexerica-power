// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { History } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'

import { useBergaHistory } from './history-queries'
import { HistoryWindow } from './HistoryWindow'

/** Opens the history. Only a server that announces `history: 1` gets the button. */
export function HistoryEntryButton({
  teamId,
  size = 'xs',
  className,
  onOpenSession,
}: {
  teamId: string
  size?: 'xs' | 'sm'
  className?: string
  onOpenSession: (sessionId: string) => void
}) {
  const userId = useCurrentUser()?.id ?? ''
  const enabled = useBergaHistory(teamId)
  const [open, setOpen] = useState(false)

  if (!enabled || !userId) return null

  return (
    <span className={className}>
      <Button size={size} variant="secondary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <History aria-hidden className="size-3.5" />
        {t('History')}
      </Button>
      <HistoryWindow
        open={open}
        onClose={() => setOpen(false)}
        teamId={teamId}
        userId={userId}
        onOpenSession={(sessionId) => {
          setOpen(false)
          onOpenSession(sessionId)
        }}
      />
    </span>
  )
}
