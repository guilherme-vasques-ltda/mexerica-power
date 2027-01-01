import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { useContext, useState } from 'react'

import { api } from '../../api'
import { atlasError } from '../../api/errors'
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
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { vaultItemsQuery, vaultStatusQuery } from '../../lib/query/vault'
import { hasComputer } from '../computer/here'
import { VaultInApp } from '../computer/VaultInApp'
import { AgentReason } from '../pocket/AgentReason'
import { PocketActions } from '../pocket/Pocket'
import { PocketCard } from '../pocket/PocketCard'
import { PocketError, PocketFacts } from '../pocket/PocketFacts'
import { PocketLine } from '../pocket/PocketLine'
import { SecretInput } from '../pocket/SecretInput'
import { keyService, secretTitle } from '../pocket/secretTitle'
import { requestSettingsSection } from '../settings-link/openSettings'
import { isVaultConfirmDeclined } from '../vault-confirm-contract'

import { existingVaultItem, vaultIsOn, vaultSavedReply, vaultSaveTarget } from './vaultSecretModel'

import type { CardAnswerState } from '../../components/agent/panel/replyTarget'

/**
 * A secret the agent asked for, saved to the person's Vault: encrypted on this computer
 * like any Vault item, shared with it so the agent opens it by name, and never sent to the
 * chat or the model. Only its name goes back as the reply.
 */
export function VaultSecretCard(props: Parameters<typeof SecretCard>[0]) {
  return hasComputer() ? <SecretCard {...props} /> : <VaultInApp />
}

function SecretCard({
  toolCallId,
  requestId,
  name,
  reason,
  state,
}: {
  toolCallId: string
  requestId?: string
  name: string
  reason: string
  state: CardAnswerState
}) {
  const ctx = useContext(ConnectCardContext)
  const conversation = useContext(CardConversationContext)
  const answered = useContext(DecisionAnswersContext).has(toolCallId)
  const queryClient = useQueryClient()
  const userId = useCurrentUser()?.id
  // Names only, never values: saving a name the Vault already holds replaces that item.
  const vaultItems = useQuery({ ...vaultItemsQuery(userId ?? ''), enabled: Boolean(userId) })
  const replaces = existingVaultItem(vaultItems.data ?? [], name) !== undefined
  // Read again while it is off, so turning it on in Settings enables Save here without a reload.
  const vaultStatus = useQuery({
    ...vaultStatusQuery(userId ?? ''),
    enabled: Boolean(userId),
    refetchInterval: (query) => (vaultIsOn(query.state.data) === false ? 3_000 : false),
  })
  const vaultOff = vaultIsOn(vaultStatus.data) === false
  const [value, setValue] = useState('')
  const [cancelled, setCancelled] = useState<'no' | 'sending' | 'yes'>('no')
  const card = { toolCallId, requestId, question: reason, secretName: name }
  const reply = useSavedReply(ctx, card)

  // What was typed was for the question as it read then.
  const { box, changed, onAnswering } = useQuestionChange<HTMLDivElement>(
    ctx,
    card,
    value !== '' || reply.held,
    () => {
      setValue('')
      reply.forget()
    },
  )
  const save = useMutation({
    mutationFn: async () => {
      const [status, items] = await Promise.all([api.vaultStatus(), api.vaultItems()])
      const target = vaultSaveTarget(status, items, name)

      if (!target)
        throw atlasError({
          code: 'vault_desktop',
          message: t('Turn on the Vault on this computer in Settings first.'),
        })
      await api.vaultSet(name, value, target.deviceIds, target.updatedAt)
    },
    // Every Vault list on screen (queryKeys.vault) reads the new item.
    onSettled: () => {
      // Not waited for: the Bot hears of the save at once.
      void queryClient.invalidateQueries({ predicate: (q) => q.queryKey[2] === 'vault' })
    },
    onError: (err) => {
      if (!isVaultConfirmDeclined(err))
        toast.apiError(t('Could not save it to the Vault'), err, {
          fallback: t('Check your connection and try again.'),
        })
    },
  })
  // The line stays with its own conversation.
  const submit = async () => {
    try {
      await save.mutateAsync()
    } catch {
      return
    }
    setValue('')
    await reply.send(vaultSavedReply(name))
  }
  const saved = reply.sent || answered
  const refused = saved || state === 'closed' ? undefined : reply.refused
  const interactive = Boolean(ctx?.send) && state === 'open' && cancelled === 'no'
  const canType = interactive && !vaultOff

  if (cancelled === 'yes')
    return (
      <PocketLine end="refused" data-tool-call-id={toolCallId}>
        {t('Dismissed. It carries on without an answer.')}
      </PocketLine>
    )
  if (saved || refused || state === 'closed')
    return (
      <SecretDone
        {...{ toolCallId, name, state, refused }}
        saved={saved || refused ? t('Saved to the Vault.') : undefined}
      />
    )
  const failed = save.isError && !isVaultConfirmDeclined(save.error)
  const saveLabel = replaces ? t('Replace') : t('Save to the Vault')
  const notNow = ctx?.dismiss && (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={!interactive || save.isPending}
      onClick={() => {
        setCancelled('sending')
        void ctx.dismiss?.(card).then((ok) => setCancelled(ok ? 'yes' : 'no'))
      }}
    >
      {t('Not now')}
    </Button>
  )

  return (
    <PocketCard
      ref={box}
      data-tool-call-id={toolCallId}
      data-decision-question={reason || undefined}
      title={secretTitle(name, conversation?.name)}
      why={reason && <AgentReason text={reason} />}
      note={
        <>
          <Lock aria-hidden className="me-1 inline size-3.5 align-[-2px]" />
          {t('Never shown in the chat or to the AI.')}
        </>
      }
      details={
        <PocketFacts
          facts={[
            [t('Name in the Vault'), <code key="name">{name}</code>],
            [t('Where it is kept'), t('Saves to your Vault, encrypted on this computer.')],
            [
              t('Who can use it'),
              t(
                'You can use it. Bots need access to this item on their computer. Manage access in Settings › Vault.',
              ),
            ],
          ]}
        />
      }
    >
      {changed && <QuestionChanged className="mb-3" />}
      {vaultOff ? (
        <div role="status">
          <p className="text-[13px] text-secondary">
            {t('First, turn on the Vault. What you save in it stays encrypted on this computer.')}
          </p>
          <PocketActions>
            <Button type="button" size="sm" onClick={() => requestSettingsSection('account.vault')}>
              {t('Turn on the Vault')}
            </Button>
            {notNow}
          </PocketActions>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (canType && value && !save.isPending) void submit()
          }}
        >
          <SecretInput
            label={keyService(name) ?? name}
            value={value}
            disabled={!canType || save.isPending}
            onValue={(next) => {
              onAnswering()
              setValue(next)
            }}
          />
          {replaces && (
            <p role="status" className="mt-2 text-[12.5px] text-secondary">
              {t(
                'A secret with this name already exists; saving replaces its value on all of its devices.',
              )}
            </p>
          )}
          {failed && (
            <PocketError>{t('Could not save it. What you typed is still here.')}</PocketError>
          )}
          <PocketActions>
            <Button type="submit" size="sm" disabled={!canType || !value || save.isPending}>
              {save.isPending ? t('Saving…') : failed ? t('Try again') : saveLabel}
            </Button>
            {notNow}
          </PocketActions>
        </form>
      )}
    </PocketCard>
  )
}
