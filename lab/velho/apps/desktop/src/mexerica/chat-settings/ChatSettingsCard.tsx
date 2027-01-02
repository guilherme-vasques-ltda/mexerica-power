import clsx from 'clsx'
import { useContext, useState } from 'react'

import { CardConversationContext } from '../../components/agent/panel/connectCardContext'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { PocketActions } from '../pocket/Pocket'
import { PocketCard } from '../pocket/PocketCard'
import { PocketLine } from '../pocket/PocketLine'

import { chatSettingsReady } from './contract'
import { proposalKey, useChatSettingsCapabilities, useSettingProposal } from './use-chat-settings'

import type { SettingProposal } from './contract'
import type { ReactNode } from 'react'

const settingLabel = (proposal: SettingProposal) =>
  ({
    'bot.name': t('Bot name|chat settings'),
    'bot.avatar': t('Bot face|chat settings'),
    'bot.model_config': t('Model settings|chat settings'),
    'bot.instructions': t('Bot instructions|chat settings'),
    'team.name': t('Team name|chat settings'),
    'automation.enabled': t('Automation on or off|chat settings'),
  })[proposal.setting] ?? proposal.label

/** A Bot's instructions can be long: they keep their lines and scroll inside the card. */
const VALUE = 'max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-main'

/**
 * Draws the settings card where the open request asks for one and the server announces it. Any
 * other case shows `fallback`: the plain question an older app draws, whose answer changes nothing.
 */
export function ChatSettingsOr({
  proposalId,
  requestId,
  question,
  fallback,
}: {
  proposalId: string
  requestId: string
  question: string
  fallback: ReactNode
}) {
  const ready = chatSettingsReady(useChatSettingsCapabilities())
  const conversation = useContext(CardConversationContext)
  const proposal = useSettingProposal(proposalId, ready).data

  if (!ready || !proposal || !conversation || proposal.sessionId !== conversation.sessionId)
    return <>{fallback}</>

  return (
    <ChatSettingsCard
      proposal={proposal}
      requestId={requestId}
      question={question}
      sessionId={conversation.sessionId}
    />
  )
}

/** How each answered proposal reads as one line; an open one never does. */
const ENDS = {
  done: 'done',
  refused: 'refused',
  failed: 'refused',
  expired: 'over',
  open: 'over',
} as const

function outcome(proposal: SettingProposal): string | null {
  switch (proposal.status) {
    case 'done':
      return t('Done. The setting was changed.|chat settings')
    case 'refused':
      return t('Kept as it was. Nothing changed.|chat settings')
    case 'expired':
      return t('This proposal expired. Nothing changed.|chat settings')
    case 'failed':
      return t('The change was not made.|chat settings')
    case 'executing':
      return t('Making the change…|chat settings')
    case 'open':
      return null
  }
}

/**
 * The authorization card: exactly what changes, before and after, as the server recorded it. Only
 * Authorize runs the change, on the server, with this person's session; the card never answers
 * with words.
 */
export function ChatSettingsCard({
  proposal,
  requestId,
  question,
  sessionId,
}: {
  proposal: SettingProposal
  requestId: string
  question: string
  sessionId: string
}) {
  const [busy, setBusy] = useState(false)
  const expired = proposal.status === 'open' && new Date(proposal.expiresAt) <= new Date()
  const shown = expired ? { ...proposal, status: 'expired' as const } : proposal
  const settled = outcome(shown)

  const decide = async (decision: 'approve' | 'refuse') => {
    setBusy(true)
    try {
      const next = await window.api.mexericaDecideSettingProposal(
        proposal.id,
        decision,
        { sessionId, requestId },
        locale,
      )

      queryClient.setQueryData(proposalKey(next.id), next)
    } catch (err) {
      toast.apiError(t('Could not save your decision|chat settings'), err, {
        fallback: t('Check your connection and try again.'),
      })
      // Decided elsewhere meanwhile: show what the server now says.
      void queryClient.invalidateQueries({ queryKey: proposalKey(proposal.id) })
    } finally {
      setBusy(false)
    }
  }

  const what = `${settingLabel(proposal)}: ${proposal.target}`

  if (settled && shown.status !== 'executing')
    return (
      <PocketLine end={ENDS[shown.status]}>
        {what} · {settled}
      </PocketLine>
    )

  return (
    <PocketCard title={<h3>{question}</h3>} why={what}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
        <dt className="text-secondary">{t('Before|chat settings')}</dt>
        <dd className={VALUE}>{proposal.before || '—'}</dd>
        <dt className="text-secondary">{t('After|chat settings')}</dt>
        <dd className={clsx(VALUE, 'font-medium')}>{proposal.after || '—'}</dd>
      </dl>
      {settled ? (
        <p role="status" className="mt-3 text-[13px] text-main">
          {settled}
        </p>
      ) : (
        <PocketActions>
          <Button size="sm" disabled={busy} onClick={() => void decide('approve')}>
            {t('Authorize|chat settings')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void decide('refuse')}
          >
            {t('Keep as it is|chat settings')}
          </Button>
        </PocketActions>
      )}
    </PocketCard>
  )
}
