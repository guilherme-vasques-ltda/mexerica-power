import { useMutation, useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { permissionsQuery, rehearseAutomation } from './permissions'

import type { AgentTrigger } from '../../api/agent-trigger-types'

/**
 * Runs one automation for real with its owner answering in the conversation. Hidden when its Bot
 * does not ask before acting, and on servers that cannot do it.
 */
export function RehearseButton({
  teamId,
  trigger,
  unsaved,
  onSave,
  onStarted,
}: {
  teamId: string
  trigger: AgentTrigger
  unsaved: boolean
  /** Saves the form first; false when it could not. */
  onSave: () => Promise<boolean>
  onStarted: (sessionId?: string) => void
}) {
  const { data } = useQuery(permissionsQuery(teamId, trigger.id))
  const [asking, setAsking] = useState(false)
  const sending = useRef<Promise<void>>(undefined)
  // One press, one run: a retry after a lost answer sends the same id, and the server runs it once.
  const press = useRef<string>(undefined)
  const start = useMutation({
    mutationFn: async () => {
      if (unsaved && !(await onSave())) return
      press.current ??= crypto.randomUUID()
      const sessionId = await rehearseAutomation(teamId, trigger.id, press.current)

      press.current = undefined
      toast.success(
        t('Rehearsal started'),
        t(
          'Answer each request in the conversation. If the Bot is busy, it starts when it is free.',
        ),
      )
      onStarted(sessionId)
    },
    onError: (error) =>
      toast.apiError(t('Could not start the rehearsal'), error, {
        fallback: t('Check your connection and try again.'),
      }),
  })

  if (!data?.rehearsal || data.state !== 'ready') return null

  /** A second click, even before the dialog redraws, waits for the first. */
  function confirm() {
    sending.current ??= start
      .mutateAsync()
      .catch(() => {})
      .finally(() => {
        sending.current = undefined
      })

    return sending.current
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="xs"
        disabled={start.isPending}
        onClick={() => setAsking(true)}
      >
        {unsaved ? t('Save and rehearse') : t('Rehearse')}
      </Button>
      <ConfirmDialog
        open={asking}
        title={t('Rehearse "{name}"?', { name: trigger.name })}
        icon={null}
        description={[
          t('It is not a simulation: the Bot does the work for real.'),
          t(
            'Each step that needs your permission asks you in the conversation and waits up to 2 minutes. Without an answer, it is skipped.',
          ),
        ].map((line) => (
          <p key={line}>{line}</p>
        ))}
        confirmLabel={unsaved ? t('Save and rehearse') : t('Rehearse')}
        onConfirm={confirm}
        onClose={() => setAsking(false)}
      />
    </>
  )
}
