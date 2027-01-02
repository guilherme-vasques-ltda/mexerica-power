import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { RUNTIME_INSTANCES_CHANGED } from '../../hooks/useRuntimeInstances'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useResearchOffer } from '../research/use-research'

import { words } from './piMoveWords'

import type { EngineMove } from '../../../shared/mexerica/pi-connections'

const unreachable = () => t('Check that the computer is on and the AI is connected.')

const problem = (code: string | undefined) => {
  switch (code) {
    case 'conversation_busy':
      return t('Finish active tasks, approvals and routines before switching.')
    case 'model_not_offered':
      return t(
        'The model this Agent uses is not available there. Choose another one and try again.',
      )
    case undefined:
    default:
      return unreachable()
  }
}

export function PiMoveAction({
  move,
  research = false,
  disabled,
  onMove,
}: {
  move: EngineMove
  /** The server has the Web research page, where the person adds a search key. */
  research?: boolean
  disabled?: boolean
  onMove: () => Promise<unknown>
}) {
  const [asking, setAsking] = useState(false)
  const { action, title, description } = words(move, research)

  return (
    <div className="space-y-2 px-3 pb-3 text-xs">
      {!move.ready && <p className="text-secondary">{unreachable()}</p>}
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={disabled || !move.ready}
        onClick={() => setAsking(true)}
      >
        {action}
      </Button>
      <AppAlertDialog
        open={asking}
        title={title}
        description={description}
        confirmLabel={action}
        onClose={() => setAsking(false)}
        onConfirm={async () => {
          await onMove().catch(() => {})
        }}
      />
    </div>
  )
}

/** The owner's way from the built-in AI to Pi, and back; nothing where the server offers neither. */
export function PiMove({
  teamId,
  bot,
  runtimeId,
  disabled,
}: {
  teamId: string
  bot: string
  runtimeId: string
  disabled?: boolean
}) {
  const research = useResearchOffer(useCurrentUser()?.id ?? '') !== null
  // Every engine the Agent was on has an answer kept, and a move makes all of them old.
  const queryKey = ['user', 'engine-move', teamId, bot] as const
  const { data: move } = useQuery(
    {
      queryKey: [...queryKey, runtimeId],
      queryFn: async () => (await window.api.engineMove?.({ teamId, sessionId: bot })) ?? null,
      staleTime: 15_000,
      // Right after the app opens, this computer's AI programs are still signing in.
      retry: 6,
      retryDelay: (attempt) => Math.min(500 * 2 ** attempt, 5000),
    },
    queryClient,
  )
  const change = useMutation(
    {
      mutationFn: async (to: EngineMove['to']) =>
        window.api.engineMoveStart?.({ teamId, sessionId: bot, to }),
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
        window.dispatchEvent(new Event('nuphos:conversation-runtime-moved'))
      },
      onSettled: () => {
        void queryClient.invalidateQueries({ queryKey })
        window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
      },
      onError: (cause) =>
        toast.apiError(t('Could not switch engines'), cause, { safeDescription: problem }),
    },
    queryClient,
  )

  return (
    move && (
      <PiMoveAction
        move={move}
        research={research}
        disabled={disabled || change.isPending}
        onMove={() => change.mutateAsync(move.to)}
      />
    )
  )
}
