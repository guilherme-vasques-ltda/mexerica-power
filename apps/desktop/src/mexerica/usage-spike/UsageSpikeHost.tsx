import { useEffect, useRef } from 'react'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { requestSettingsSection } from '../settings-link/openSettings'
import { currentVoiceToTextAccount } from '../voice/voice-to-text'

import { useUsageSpike } from './queries'
import { spikeBasis, spikeConversation, spikeTitle } from './words'

import type { UsageSpikeNotice } from '../../../shared/mexerica/usage-spike'

const TOAST_MS = 30_000
const openUsage = () => requestSettingsSection('workspace.computers')

/** Tells the person, once a day, that their use is far above their normal: in the app when they
 *  are looking at it, else as a system notification. */
export function UsageSpikeHost({
  teamId,
  onOpenConversation,
}: {
  teamId: string
  onOpenConversation: (sessionId: string, teamId: string) => void
}) {
  const userId = useCurrentUser()?.id
  const { data, dataUpdatedAt } = useUsageSpike(teamId)
  const notice = data?.notice
  const asked = useRef<string | null>(null)

  useEffect(() => {
    if (!notice || notice.shown || asked.current === notice.day) return
    asked.current = notice.day
    void window.api
      .mexericaClaimUsageSpike(teamId, notice.day)
      .then((claimed) => {
        if (claimed) return tell(notice, teamId, userId, onOpenConversation)
      })
      .catch(() => {
        // Not told yet: the next reading tries again. The Usage page shows it meanwhile.
        asked.current = null
      })
    // Each reading, changed or not, is a chance to try again.
  }, [dataUpdatedAt, notice, onOpenConversation, teamId, userId])

  return null
}

async function tell(
  notice: UsageSpikeNotice,
  teamId: string,
  userId: string | undefined,
  onOpenConversation: (sessionId: string, teamId: string) => void,
) {
  const title = spikeTitle(notice)
  const { conversation } = notice
  const named = spikeConversation(notice)
  const lines = [named, spikeBasis(notice)].filter((line) => line !== null)

  if (conversation && !document.hasFocus()) {
    await window.api.agentNotifyStopped({
      title,
      body: lines.join(' '),
      sessionId: conversation.sessionId,
      teamId,
      owner: currentVoiceToTextAccount(userId) ?? undefined,
    })

    return
  }
  toast.info(
    title,
    <>
      {lines.map((line) => (
        // One line for the name, so a long one never pushes the estimate out of the toast.
        <span key={line} className={line === named ? 'block truncate' : 'block'}>
          {line}
        </span>
      ))}
      {conversation && (
        <button
          type="button"
          onClick={openUsage}
          className="mt-1 rounded text-link underline outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          {t('View usage')}
        </button>
      )}
    </>,
    {
      action: conversation
        ? {
            label: t('View conversation'),
            onClick: () => onOpenConversation(conversation.sessionId, teamId),
          }
        : { label: t('View usage'), onClick: openUsage },
      timeoutMs: TOAST_MS,
    },
  )
}
