// Under a reply the conversation was rewound to: each part set aside after it, and Undo (MEP-1551).
import { History, Undo2 } from 'lucide-react'
import { useId, useState } from 'react'

import { formatMessageTimestamp } from '../../../components/agent/panel/streamText'
import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { useRewindTarget } from './context'
import { undoRewind } from './rewind'

import type { ConversationRewind } from '../../../../shared/mexerica/rewind'
import type { RewindTarget } from './context'

export function RewindNotice({ messageId }: { messageId: string }) {
  const target = useRewindTarget()
  const cuts = target?.rewinds?.filter((rewind) => rewind.messageId === messageId)

  if (!target || !cuts?.length) return null

  return (
    <div className="mt-3 space-y-1">
      {cuts.map((rewind) => (
        <SetAside key={rewind.id} target={target} rewind={rewind} />
      ))}
    </div>
  )
}

function SetAside({ target, rewind }: { target: RewindTarget; rewind: ConversationRewind }) {
  const [asking, setAsking] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const labelId = useId()
  const undo = async () => {
    setUndoing(true)
    await undoRewind(target, rewind.id)
    setUndoing(false)
  }

  return (
    <div className="flex items-center gap-2 text-[11.5px] text-tertiary">
      <History aria-hidden className="h-3.5 w-3.5 shrink-0" />
      <span id={labelId}>
        {t('Messages set aside after this reply: {count}', { count: rewind.hidden })}
        {' · '}
        {formatMessageTimestamp(Date.parse(rewind.at))}
      </span>
      <Button
        variant="ghost"
        size="xs"
        aria-describedby={labelId}
        disabled={undoing || target.busy}
        onClick={() => (target.lastMessageId === rewind.messageId ? void undo() : setAsking(true))}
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
