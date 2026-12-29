import { useContext, useState } from 'react'

import { t } from '../../../i18n'
import { AgentReason } from '../../../mexerica/pocket/AgentReason'
import { PocketActions } from '../../../mexerica/pocket/Pocket'
import { PocketCard } from '../../../mexerica/pocket/PocketCard'
import { PocketError, PocketFacts } from '../../../mexerica/pocket/PocketFacts'
import { PocketLine } from '../../../mexerica/pocket/PocketLine'
import { SecretInput } from '../../../mexerica/pocket/SecretInput'
import { keyService, secretTitle } from '../../../mexerica/pocket/secretTitle'
import { Button } from '../../ui/button'

import { CardConversationContext, ConnectCardContext } from './connectCardContext'
import { secretFieldsSavedReply, secretSavedReply } from './connectCardModel'
import { DecisionAnswersContext } from './decisionAnswers'
import { DismissReason } from './DismissReason'
import { QuestionChanged } from './QuestionChanged'
import { secretSaveFailure } from './secretCardModel'
import { SecretDone } from './SecretDone'
import { useQuestionChange } from './useQuestionChange'
import { useSavedReply } from './useSavedReply'

import type { CardAnswerState } from './replyTarget'
import type { SecretField } from './secretCardModel'

/**
 * A secret the agent asked for: the value goes straight to a file on its
 * runtime, and only the file's path is sent as the reply. With `fields` it
 * asks for a website form's details together, one file each, and names the
 * site they are entered on. Dismiss declines it instead: the agent is told no
 * value is coming, and nothing is sent. Once saved, dismissed or closed, the
 * card is one line.
 */
export function SecretCard({
  toolCallId,
  requestId,
  name,
  reason,
  fields,
  site,
  state,
}: {
  toolCallId: string
  requestId?: string
  name: string
  reason: string
  /** The details asked for together, and the site they are entered on. */
  fields?: SecretField[]
  site?: string
  /** Whether the value can be sent now, and if not, why. */
  state: CardAnswerState
}) {
  const ctx = useContext(ConnectCardContext)
  const conversation = useContext(CardConversationContext)
  const answered = useContext(DecisionAnswersContext).has(toolCallId)
  // One value per field; a single secret is the only one.
  const [values, setValues] = useState<string[]>(() => (fields ?? [name]).map(() => ''))
  const complete = values.every(Boolean)
  const [phase, setPhase] = useState<'idle' | 'saving' | 'outdated' | 'error'>('idle')
  const interactive = Boolean(ctx?.saveSecret) && state === 'open'
  const [dismissed, setDismissed] = useState<'no' | 'sending' | 'yes'>('no')
  const [asking, setAsking] = useState(false)

  const card = { toolCallId, requestId, question: reason, secretName: name }
  const reply = useSavedReply(ctx, card)

  // What was typed was for the question as it read then.
  const { box, changed, onAnswering } = useQuestionChange<HTMLDivElement>(
    ctx,
    card,
    values.some(Boolean) || reply.held,
    () => {
      setValues((current) => current.map(() => ''))
      reply.forget()
    },
  )
  const setValue = (next: string, index = 0) => {
    onAnswering()
    setValues((current) => current.map((old, at) => (at === index ? next : old)))
  }
  const submit = async () => {
    if (!ctx?.saveSecret || !complete || dismissed !== 'no') return
    // One after another: a failure leaves nothing sent, and a retry writes every field again.
    const saved: { name: string; path: string }[] = []

    setPhase('saving')
    try {
      for (const [index, field] of (fields ?? [{ name }]).entries())
        saved.push({
          name: field.name,
          path: await ctx.saveSecret(field.name, values[index] ?? ''),
        })
      setValues((current) => current.map(() => ''))
      setPhase('idle')
    } catch (error) {
      setPhase(secretSaveFailure(error))

      return
    }
    await reply.send(
      fields
        ? secretFieldsSavedReply(name, saved)
        : `${secretSavedReply(name)}${saved[0]?.path ?? ''}`,
    )
  }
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
        toolCallId={toolCallId}
        name={fields && site ? site : name}
        saved={saved || refused ? t('Saved on the runtime.') : undefined}
        {...{ state, refused }}
      />
    )
  // A runtime too old for an inline value refuses it by design: the card names
  // the update instead of a retry that would fail the same way.
  const outdated = phase === 'outdated'
  const service = fields && site ? undefined : keyService(name)

  const busy = phase === 'saving' || dismissed === 'sending'

  return (
    <PocketCard
      ref={box}
      data-tool-call-id={toolCallId}
      data-decision-question={reason || undefined}
      title={
        fields && site
          ? t('Details needed for {site}', { site })
          : secretTitle(name, conversation?.name)
      }
      why={reason && <AgentReason text={reason} />}
      note={
        outdated
          ? undefined
          : fields && site
            ? t(
                'The values are written to files on the runtime and entered on {site} without passing through this conversation.',
                { site },
              )
            : t(
                'The value is written to a file on the runtime and never appears in this conversation.',
              )
      }
      details={
        service && <PocketFacts facts={[[t('Technical name'), <code key="name">{name}</code>]]} />
      }
    >
      {changed && <QuestionChanged className="mb-3" />}
      {outdated && (
        <p className="text-[13px] text-main">
          {t(
            'The computer running this task needs a newer Nuphos Desktop to save a secret. Update Nuphos Desktop there, then ask again.',
          )}
        </p>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        {!outdated && (
          <div className="flex flex-col gap-2.5">
            {(fields ?? [{ name, label: undefined }]).map((field, index) => (
              <div key={field.name}>
                {field.label && (
                  <div aria-hidden className="mb-1 text-[12.5px] text-secondary">
                    {field.label}
                  </div>
                )}
                <SecretInput
                  label={field.label ?? service ?? name}
                  value={values[index] ?? ''}
                  disabled={!interactive || phase === 'saving'}
                  onValue={(next) => setValue(next, index)}
                />
              </div>
            ))}
          </div>
        )}
        {phase === 'error' && (
          <PocketError>{t('Could not save it on the runtime. Try again.')}</PocketError>
        )}
        {!outdated && <SecretBlocked state={ctx?.saveSecret ? state : 'notOwner'} />}
        <PocketActions>
          {!outdated && (
            <Button type="submit" size="sm" disabled={!interactive || !complete || busy}>
              {phase === 'saving' ? t('Saving…') : t('Send securely')}
            </Button>
          )}
          {/* Declining is an answer anyone who may answer here can give, as on a question card. */}
          {ctx?.answer && ctx.dismiss && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              aria-expanded={asking}
              onClick={() => setAsking((open) => !open)}
            >
              {t('Dismiss')}
            </Button>
          )}
        </PocketActions>
      </form>
      {asking && ctx?.answer && ctx.dismiss && (
        <div className="mt-3">
          <DismissReason
            onDismiss={(why) => {
              setDismissed('sending')
              void ctx.dismiss?.(card, why).then((ok) => setDismissed(ok ? 'yes' : 'no'))
            }}
            onClose={() => setAsking(false)}
          />
        </div>
      )}
    </PocketCard>
  )
}

/** Why the value can't be sent right now, and what makes it possible. */
function SecretBlocked({ state }: { state: CardAnswerState | 'notOwner' }) {
  const why = {
    open: null,
    notOwner: t('Only the owner of this conversation can provide this secret.'),
    offline: t(
      "The runtime isn't reachable. Wake or reconnect the computer it runs on to send this.",
    ),
    loading: null,
    // A closed request shows as one line instead.
    closed: null,
  }[state]

  return why && <div className="mt-2 text-[12.5px] text-secondary">{why}</div>
}
