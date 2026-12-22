// Under the reply a conversation was rewound to: how much was set aside, and Undo (MEP-1551).
import { History, Undo2 } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { useRewindTarget } from './context'
import { undoRewind } from './rewind'

export function RewindNotice({ messageId }: { messageId: string }) {
  const target = useRewindTarget()
  const [asking, setAsking] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const rewind = target?.rewind

  if (!target || rewind?.messageId !== messageId) return null
  const undo = async () => {
    setUndoing(true)
    await undoRewind(target, rewind.id)
    setUndoing(false)
  }

  return (
    <div className="mt-3 flex items-center gap-2 text-[11.5px] text-tertiary">
      <History aria-hidden className="h-3.5 w-3.5 shrink-0" />
      <span>{t('Messages set aside after this reply: {count}', { count: rewind.hidden })}</span>
      <Button
        variant="ghost"
        size="xs"
        disabled={undoing || target.busy}
        onClick={() => (target.lastMessageId === messageId ? void undo() : setAsking(true))}
      >
        <Undo2 aria-hidden className="h-3.5 w-3.5" />
        {t('Undo')}
      </Button>
      <div className="h-px flex-1 bg-line-control/60" />
      <AppAlertDialog
        open={asking}
        title={t('Undo the rewind?')}
        description={t(
          'The messages set aside return. What comes after this reply now is set aside in their place, and you can return to it.',
        )}
        icon={<Undo2 className="h-4 w-4" />}
        confirmLabel={t('Undo')}
        onConfirm={undo}
        onClose={() => setAsking(false)}
      />
    </div>
  )
}
