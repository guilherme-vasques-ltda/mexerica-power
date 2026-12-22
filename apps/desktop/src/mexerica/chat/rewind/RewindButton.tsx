// "Rewind to here", among the actions of each of the Bot's earlier replies (MEP-1551).
import { History } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { useRewindTarget } from './context'
import { rewindTo } from './rewind'

export function RewindButton({ messageId }: { messageId: string }) {
  const target = useRewindTarget()
  const [asking, setAsking] = useState(false)

  if (!target || target.lastMessageId === messageId) return null

  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        className="size-7 text-tertiary"
        title={target.busy ? t('Wait for the reply to end to rewind.') : t('Rewind to here')}
        aria-label={t('Rewind to here')}
        disabled={target.busy}
        onClick={() => setAsking(true)}
      >
        <History className="size-3.5" />
      </Button>
      <AppAlertDialog
        open={asking}
        title={t('Rewind to this reply?')}
        description={t(
          'The messages after this reply leave the conversation, and the Bot no longer receives them. Files, memories and Tasks stay as they are. You can undo this.',
        )}
        icon={<History className="h-4 w-4" />}
        confirmLabel={t('Rewind')}
        onConfirm={() => rewindTo(target, messageId)}
        onClose={() => setAsking(false)}
      />
    </>
  )
}
