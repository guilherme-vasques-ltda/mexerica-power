import { CircleAlert } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { AgentMessageMention } from '../../api/agent-types'
import type { ComputerWaitRecovery } from './contract'

const actionClass =
  'h-auto min-h-8 min-w-0 max-w-full py-1.5 whitespace-normal [overflow-wrap:anywhere]'

const heading = (item: ComputerWaitRecovery) =>
  item.status === 'expired'
    ? t('The 24-hour wait has expired')
    : item.status === 'cancelled'
      ? t('Cancelled')
      : item.status === 'dispatching'
        ? t('Checking with the computer whether it was received…')
        : t('Delivery could not be confirmed.')

/**
 * This person's held sends that did not run (MEP-796), each with a way back: its text into the
 * composer, added after whatever is already there, to be reviewed and sent by hand. Preparing the
 * draft keeps the server copy available until the sender discards it.
 */
export function ComputerWaitRecoveryCards({
  items,
  sessionId,
  teamId,
  insert,
}: {
  items: ComputerWaitRecovery[]
  sessionId: string
  teamId: string | undefined
  /** Puts text, files, and mentions into this conversation's composer without sending them; absent while it cannot. */
  insert:
    ((text: string, filePaths?: string[], mentions?: AgentMessageMention[]) => void) | undefined
}) {
  const mounted = useRef(false)

  useLayoutEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState<string | null>(null)
  const shown = items.filter((item) => !settled.has(item.waitId))
  const settle = (waitId: string) => setSettled((prev) => new Set(prev).add(waitId))
  const dismiss = (waitId: string) =>
    window.api.mexericaDismissComputerWaitDraft(sessionId, waitId, teamId)

  async function prepare(item: ComputerWaitRecovery) {
    if (!insert) return
    setBusy(item.waitId)
    try {
      const draft = await window.api.mexericaComputerWaitDraft(sessionId, item.waitId, teamId)

      if (!mounted.current) return
      insert(draft.text, draft.filePaths, draft.mentions)
      settle(item.waitId)
      if (draft.missingFiles)
        toast.error(
          t('Draft prepared without some files'),
          t('{n} attached files are no longer available. Attach them again before sending.', {
            n: draft.missingFiles,
          }),
        )
      else toast.success(t('Draft prepared. Review it before sending.'))
    } catch (error) {
      toast.apiError(t('Could not prepare the draft'), error)
    } finally {
      setBusy(null)
    }
  }

  async function discard(item: ComputerWaitRecovery) {
    setBusy(item.waitId)
    try {
      await dismiss(item.waitId)
      settle(item.waitId)
    } catch (error) {
      toast.apiError(t('Could not discard the message'), error)
    } finally {
      setBusy(null)
    }
  }

  if (shown.length === 0) return null

  return (
    <div className="flex flex-col gap-1.5 pb-2 pt-3">
      {shown.map((item) => (
        <div
          key={item.waitId}
          role="alert"
          className="flex flex-wrap items-start gap-2 rounded-lg border border-line-control/80 bg-surface-muted px-3 py-2"
        >
          <div className="flex min-w-0 flex-[1_1_12rem] items-start gap-2">
            <CircleAlert
              aria-hidden
              className="mt-0.5 h-4 w-4 shrink-0 text-error"
              strokeWidth={2}
            />
            <div className="min-w-0 flex-1 break-words">
              <div className="text-[12.5px] font-medium text-main">{heading(item)}</div>
              <div className="text-[12px] text-secondary">
                {item.status !== 'dispatching' &&
                  !item.deliveryUncertain &&
                  t(
                    'This message was not sent. You can prepare a draft and send it again yourself.',
                  )}
              </div>
              {item.text && (
                <div className="mt-0.5 truncate text-[12px] text-tertiary" title={item.text}>
                  {item.text}
                </div>
              )}
            </div>
          </div>
          {/* Its delivery is being checked: neither sent nor free to send again yet. */}
          <div
            className={
              item.status === 'dispatching'
                ? 'hidden'
                : 'ms-auto flex min-w-0 max-w-full flex-wrap justify-end gap-1'
            }
          >
            <Button
              size="sm"
              variant="secondary"
              className={actionClass}
              disabled={busy !== null || !insert}
              onClick={() => void prepare(item)}
            >
              {t('Prepare a draft to resend')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className={actionClass}
              disabled={busy !== null}
              onClick={() => void discard(item)}
            >
              {t('Discard')}
            </Button>
          </div>
        </div>
      ))}
    </div>
  )
}
