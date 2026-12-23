import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type {
  PauseAction,
  PauseActionResult,
  TurnPause,
  TurnPauseCapabilities,
} from '../../../shared/mexerica/turn-pause'

type Props = {
  pause: TurnPause
  capabilities: TurnPauseCapabilities
  sessionId: string
  teamId: string | undefined
  queryKey: readonly unknown[]
  /** In a group: whose turn it is. */
  botName?: string
  /** False for someone in the chat who does not take care of the Bot: they see it, without buttons. */
  canDecide?: boolean
  /** Takes the card off the screen; by default the conversation has no pause any more. */
  onSettled?: () => void
}

function headline(pause: TurnPause): string {
  const count = String(pause.count)

  if (pause.code === 'cycle')
    return t('The bot went back and forth between the same steps {count} times and stopped.', {
      count,
    })
  if (pause.code === 'error')
    return t('The bot ran into the same problem {count} times and stopped.', { count })

  return t('The bot repeated the same action {count} times and stopped.', { count })
}

const FAILURES: Record<Exclude<PauseActionResult, 'done' | 'already'>, () => string> = {
  settled: () => t('This was already handled somewhere else.'),
  expired: () => t('This waited too long and was let go. Send a new message to continue.'),
  gone: () => t('This pause is no longer here.'),
  refused: () => t('You cannot do this here.'),
  failed: () => t('Could not send your answer. Try again.'),
}

const WORKING: Record<PauseAction, () => string> = {
  continue: () => t('Continuing…'),
  cancel: () => t('Cancelling…'),
  reassign: () => t('Reassigning…'),
}

/**
 * The card of a turn that stopped by itself and waits for the person: Continue, Reassign or
 * Cancel. What it shows comes from the server; a click is answered once, and a second one, from
 * here or another window, hears what already happened.
 */
export function TurnPauseCard({
  pause,
  capabilities,
  sessionId,
  teamId,
  queryKey,
  botName,
  canDecide = true,
  onSettled,
}: Props) {
  const queryClient = useQueryClient()
  const settled = onSettled ?? (() => queryClient.setQueryData(queryKey, null))
  const [working, setWorking] = useState<PauseAction | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)
  const canReassign = capabilities.reassign && pause.candidates.length > 0

  const answer = async (action: PauseAction, target?: { sessionId: string; title: string }) => {
    if (working) return
    setWorking(action)
    setFailure(null)
    const result = await window.api
      .mexericaAnswerTurnPause(sessionId, pause.id, action, teamId, target?.sessionId)
      .catch((): PauseActionResult => 'failed')

    setWorking(null)
    if (result === 'done' || result === 'already') {
      settled()
      if (action === 'cancel') toast.info(t('The task was cancelled.'))
      else if (action === 'reassign' && target)
        toast.info(t('The task went to {name}.', { name: target.title }))

      return
    }
    setFailure(FAILURES[result]())
    if (result === 'failed') return
    // The card leaves with its line, so the reason is said where it can still be read.
    toast.info(FAILURES[result]())
    settled()
  }

  return (
    <div
      role="group"
      aria-label={t('The bot stopped and needs you')}
      className="mx-3 mb-2 space-y-2 rounded-xl border border-line-control bg-surface-raised p-3 text-sm shadow-sm"
    >
      {botName && <p className="truncate text-xs font-medium text-secondary">{botName}</p>}
      <p className="font-medium text-main">{headline(pause)}</p>
      <p className="text-xs text-secondary">
        {canDecide
          ? t('Nothing is lost. Choose what happens next.')
          : t('Whoever takes care of this Bot decides. A new message from you also gets it going.')}
      </p>
      {!canDecide ? null : choosing ? (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-main">{t('Pick the Bot that takes this task')}</p>
          <div className="flex flex-wrap gap-2">
            {pause.candidates.map((candidate) => (
              <Button
                key={candidate.sessionId}
                variant="secondary"
                size="sm"
                disabled={working !== null}
                onClick={() => void answer('reassign', candidate)}
              >
                {candidate.title}
              </Button>
            ))}
            <Button
              variant="ghost"
              size="sm"
              disabled={working !== null}
              onClick={() => {
                setChoosing(false)
              }}
            >
              {t('Back')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            size="sm"
            disabled={working !== null || !capabilities.continue}
            onClick={() => void answer('continue')}
          >
            {working === 'continue' ? WORKING.continue() : t('Continue')}
          </Button>
          {canReassign && (
            <Button
              variant="secondary"
              size="sm"
              disabled={working !== null}
              onClick={() => {
                setChoosing(true)
              }}
            >
              {working === 'reassign' ? WORKING.reassign() : t('Reassign')}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            disabled={working !== null || !capabilities.cancel}
            onClick={() => void answer('cancel')}
          >
            {working === 'cancel' ? WORKING.cancel() : t('Cancel')}
          </Button>
        </div>
      )}
      {failure && (
        <p role="alert" className="text-xs text-status-danger">
          {failure}
        </p>
      )}
    </div>
  )
}
