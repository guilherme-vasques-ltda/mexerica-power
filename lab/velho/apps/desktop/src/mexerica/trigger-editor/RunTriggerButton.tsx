import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import { triggerAnomalyLabel } from './anomalyLabel'

import type { AgentTrigger } from '../../api/agent-trigger-types'

/** How it runs now, by what starts it: a place has no time to keep and no event to stand in for. */
function whatRuns({ triggerType }: AgentTrigger): string {
  if (triggerType === 'cron')
    return t(
      'It runs for real, with the permissions of this automation. The next scheduled time does not change.',
    )
  if (triggerType === 'place')
    return t('It runs for real, with the permissions of this automation.')

  return t(
    'It runs for real, with the permissions of this automation, using a test event instead of a real one.',
  )
}

/** What the person should know before it runs for real, the plainest first. */
function warnings(trigger: AgentTrigger): string[] {
  const latest = trigger.runAnomalies?.at(-1)
  const cutOff = latest?.reason === 'cut-off-after-tools' && trigger.missedRunAt

  return [
    whatRuns(trigger),
    ...(trigger.enabled ? [] : [t('It is paused and stays paused after this run.')]),
    ...(cutOff ? [triggerAnomalyLabel(latest.reason)] : []),
  ]
}

function reportRefusal(error: unknown) {
  const title = t('Could not run the automation')

  if (parseAtlasError(error).code === 'trigger_target_session_archived')
    toast.error(title, t('The conversation is archived. Restore it and try again.'))
  else toast.apiError(title, error, { fallback: t('Check your connection and try again.') })
}

type Props = {
  teamId: string
  trigger: AgentTrigger
  disabled?: boolean
  onOpenConversation?: (sessionId: string) => void
}

/** Runs one automation once, after asking. Hidden from who cannot manage it and on older servers. */
export function RunTriggerButton(props: Props) {
  const { canManage, canRunNow } = props.trigger

  return canManage === true && canRunNow === true ? <RunButton {...props} /> : null
}

function RunButton({ teamId, trigger, disabled, onOpenConversation }: Props) {
  const [asking, setAsking] = useState(false)
  const sending = useRef<Promise<void>>(undefined)
  // One press, one run: a retry after a lost answer sends the same id, and the server runs it once.
  const press = useRef<string>(undefined)
  const client = useQueryClient()
  const run = useMutation({
    mutationFn: () => {
      press.current ??= crypto.randomUUID()

      return api.agentRunTrigger(trigger.id, press.current, teamId)
    },
    onSuccess: () => {
      const { targetSessionId } = trigger

      press.current = undefined
      toast.success(
        t('Automation started'),
        t('If the Bot is busy, it runs as soon as the Bot is free.'),
        onOpenConversation && targetSessionId
          ? {
              action: {
                label: t('Go to conversation'),
                onClick: () => onOpenConversation(targetSessionId),
              },
            }
          : undefined,
      )
      void client.invalidateQueries({ queryKey: queryKeys.triggers(teamId) })
    },
    onError: reportRefusal,
  })

  /** A second click, even before the dialog redraws, waits for the first. */
  function confirm() {
    sending.current ??= run
      .mutateAsync()
      .then(
        () => {},
        () => {},
      )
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
        disabled={disabled || run.isPending}
        className="self-start"
        onClick={() => setAsking(true)}
      >
        {t('Run now')}
      </Button>
      <ConfirmDialog
        open={asking}
        title={t('Run "{name}" now?', { name: trigger.name })}
        icon={null}
        description={warnings(trigger).map((line) => (
          <p key={line}>{line}</p>
        ))}
        confirmLabel={t('Run now')}
        onConfirm={confirm}
        onClose={() => setAsking(false)}
      />
    </>
  )
}
