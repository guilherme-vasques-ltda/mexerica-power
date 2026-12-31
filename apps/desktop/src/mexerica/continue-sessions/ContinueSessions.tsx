import { History } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { ContinueSessionsDialog } from './ContinueSessionsDialog'
import { useLocalSessions } from './useLocalSessions'

/**
 * The way in for someone who already works with Claude Code or Codex (MEP-2721). It shows only on
 * a computer that has such conversations.
 */
export function ContinueSessions({
  teamId,
  shown,
  onOpen,
}: {
  teamId: string
  shown: boolean
  onOpen: (sessionId: string, title?: string) => void
}) {
  const [open, setOpen] = useState(false)
  const { data: found } = useLocalSessions(1, shown)

  if (!found?.length) return null

  return (
    <div className="flex justify-center pt-4">
      <Button variant="ghost" onClick={() => setOpen(true)}>
        <History className="size-3.5 text-action-primary" strokeWidth={1.8} aria-hidden />
        {t('Continue a conversation from Claude Code or Codex')}
      </Button>
      {open && (
        <ContinueSessionsDialog teamId={teamId} onOpen={onOpen} onClose={() => setOpen(false)} />
      )}
    </div>
  )
}
