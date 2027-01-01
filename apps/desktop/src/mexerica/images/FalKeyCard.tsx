import { Lock } from 'lucide-react'
import { useContext, useState } from 'react'

import {
  CardConversationContext,
  ConnectCardContext,
} from '../../components/agent/panel/connectCardContext'
import { DecisionAnswersContext } from '../../components/agent/panel/decisionAnswers'
import { QuestionChanged } from '../../components/agent/panel/QuestionChanged'
import { SecretDone } from '../../components/agent/panel/SecretDone'
import { useQuestionChange } from '../../components/agent/panel/useQuestionChange'
import { useSavedReply } from '../../components/agent/panel/useSavedReply'
import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { AgentReason } from '../pocket/AgentReason'
import { PocketActions } from '../pocket/Pocket'
import { PocketCard } from '../pocket/PocketCard'
import { PocketLine } from '../pocket/PocketLine'
import { SecretInput } from '../pocket/SecretInput'
import { keyService, secretTitle } from '../pocket/secretTitle'
import { VaultSecretCard } from '../vault-card/VaultSecretCard'

import { FAL } from './contract'
import { falGrantedReply, falSpending, useFalGrant, useFalGrantChange } from './use-fal-grant'

import type { FalGrant } from './contract'
import type { ComponentProps } from 'react'

type Request = ComponentProps<typeof VaultSecretCard>
type Place = { teamId: string; sessionId: string }

/**
 * A key an Agent asks for. The fal.ai one is the key saved in Settings, used through the server; any
 * other, or one asked where this person cannot let the Agent in, goes to the Vault.
 */
export function KeyRequestCard(request: Request) {
  return keyService(request.name) === FAL.name ? (
    <FalRequest {...request} />
  ) : (
    <VaultSecretCard {...request} />
  )
}

function FalRequest(request: Request) {
  const place = useContext(CardConversationContext)
  const userId = useCurrentUser()?.id ?? ''
  const { data: grant, isLoading, isError, refetch } = useFalGrant(userId, place)

  if (isLoading) return null
  // Never the Vault here: a key pasted there would go to the Agent.
  if (isError && !grant)
    return (
      <div className="flex items-center gap-3" data-tool-call-id={request.toolCallId}>
        <p className="text-[12.5px] text-error">{t('Could not check your fal.ai key.')}</p>
        <Button size="xs" variant="secondary" onClick={() => void refetch()}>
          {t('Try again')}
        </Button>
      </div>
    )
  // Saving a key for one conversation goes to the Vault too.
  if (!grant || !place) return <VaultSecretCard {...request} />

  return <FalKeyCard {...request} {...{ userId, place, grant }} />
}

function FalKeyCard({
  toolCallId,
  requestId,
  name,
  reason,
  state,
  userId,
  place: { teamId, sessionId },
  grant,
}: Request & { userId: string; place: Place; grant: FalGrant }) {
  const ctx = useContext(ConnectCardContext)
  const agent = useContext(CardConversationContext)?.name
  const answered = useContext(DecisionAnswersContext).has(toolCallId)
  const [key, setKey] = useState('')
  const [dismissed, setDismissed] = useState<'no' | 'sending' | 'yes'>('no')
  const change = useFalGrantChange(userId)
  const card = { toolCallId, requestId, question: reason, secretName: name }
  const reply = useSavedReply(ctx, card)
  const { box, changed, onAnswering } = useQuestionChange<HTMLDivElement>(
    ctx,
    card,
    key !== '' || reply.held,
    () => {
      setKey('')
      reply.forget()
    },
  )
  const saved = reply.sent || answered
  const refused = saved || state === 'closed' ? undefined : reply.refused

  if (dismissed === 'yes')
    return (
      <PocketLine end="refused" data-tool-call-id={toolCallId}>
        {t('Dismissed. It carries on without an answer.')}
      </PocketLine>
    )
  if (saved || refused || state === 'closed')
    return (
      <SecretDone
        {...{ toolCallId, name, state, refused }}
        saved={
          saved || refused
            ? grant.allowed
              ? t('This Agent can use your fal.ai key.')
              : t('Answered')
            : undefined
        }
      />
    )
  const interactive = Boolean(ctx?.send) && state === 'open' && dismissed === 'no'
  const busy = change.isPending
  const allow = async () => {
    try {
      await change.mutateAsync({
        teamId,
        sessionId,
        allowed: true,
        ...(grant.key ? {} : { key }),
      })
    } catch {
      return
    }
    setKey('')
    await reply.send(falGrantedReply(name))
  }

  return (
    <PocketCard
      ref={box}
      data-tool-call-id={toolCallId}
      data-decision-question={reason || undefined}
      title={
        !grant.key
          ? secretTitle(name, agent)
          : agent
            ? t('Let {name} use your fal.ai key?', { name: agent })
            : t('Let this Agent use your fal.ai key?')
      }
      why={reason && <AgentReason text={reason} />}
      note={
        <>
          <Lock aria-hidden className="me-1 inline size-3.5 align-[-2px]" />
          {t('Never shown in the chat or to the AI.')} {falSpending(grant.perDay)}
        </>
      }
    >
      {changed && <QuestionChanged className="mb-3" />}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (interactive && !busy && (grant.key || key)) void allow()
        }}
      >
        <p className="text-[13px] text-secondary">
          {grant.key
            ? t('It is the key you saved in Settings. You don’t need to paste it again.')
            : t('You save it once in Settings, for every Agent you let in.')}
        </p>
        {!grant.key && (
          <div className="mt-2.5">
            <SecretInput
              label={FAL.name}
              value={key}
              disabled={!interactive || busy}
              onValue={(next) => {
                onAnswering()
                setKey(next)
              }}
            />
          </div>
        )}
        <PocketActions>
          <Button type="submit" size="sm" disabled={!interactive || busy || !(grant.key || key)}>
            {busy ? t('Saving…') : grant.key ? t('Allow use') : t('Save and allow')}
          </Button>
          {ctx?.dismiss && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!interactive || busy}
              onClick={() => {
                setDismissed('sending')
                void ctx.dismiss?.(card).then((ok) => setDismissed(ok ? 'yes' : 'no'))
              }}
            >
              {t('Not now')}
            </Button>
          )}
        </PocketActions>
      </form>
    </PocketCard>
  )
}
