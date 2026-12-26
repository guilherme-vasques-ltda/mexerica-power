import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff } from 'lucide-react'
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
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { vaultItemsQuery, vaultStatusQuery } from '../../lib/query/vault'
import { requestSettingsSection } from '../settings-link/openSettings'
import { isVaultConfirmDeclined } from '../vault-confirm-contract'

import { existingVaultItem, vaultIsOn, vaultSavedReply, vaultSaveTarget } from './vaultSecretModel'

import type { CardAnswerState } from '../../components/agent/panel/replyTarget'

/**
 * A secret the agent asked for, saved to the person's Vault: encrypted on this computer
 * like any Vault item, shared with it so the agent opens it by name, and never sent to the
 * chat or the model. Only its name goes back as the reply.
 */
export function VaultSecretCard({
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
  const saveLabel = replaces ? t('Replace') : t('Save')
  const [value, setValue] = useState('')
  const [revealed, setRevealed] = useState(false)
  const [cancelled, setCancelled] = useState<'no' | 'sending' | 'yes'>('no')
  const card = { toolCallId, requestId, question: reason, secretName: name }
  const reply = useSavedReply(ctx, card)

  // What was typed was for the question as it read then.
  const { box, changed, onAnswering } = useQuestionChange<HTMLFormElement>(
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
      <div data-tool-call-id={toolCallId} className="text-[12px] text-tertiary">
        {t('Dismissed. It carries on without an answer.')}
      </div>
    )
  if (saved || refused || state === 'closed')
    return (
      <SecretDone
        {...{ toolCallId, name, state, refused }}
        saved={saved || refused ? t('Saved to the Vault.') : undefined}
      />
    )

  return (
    <form
      ref={box}
      data-tool-call-id={toolCallId}
      data-decision-question={reason || undefined}
      className="overflow-hidden rounded-xl surface-raised bg-surface-raised"
      onSubmit={(event) => {
        event.preventDefault()
        if (canType && value && !save.isPending) void submit()
      }}
    >
      <div className="flex items-center gap-2 border-b border-line-control/60 px-4 py-3 text-[13.5px] font-medium text-main">
        <span aria-hidden className="size-2 rounded-full bg-status-warning" />
        {t('Save a secret to the Vault')}
      </div>
      <div className="flex flex-col gap-1 px-4 pt-3 text-[12.5px] text-secondary">
        {conversation?.name && <div>{t('Requested in {name}', { name: conversation.name })}</div>}
        <div>{t('Saves to your Vault, encrypted on this computer.')}</div>
        <div>
          {t(
            'You can use it. Bots need access to this item on their computer. Manage access in Settings › Vault.',
          )}
        </div>
        {reason && <div className="mt-1 font-mono text-[12px] text-tertiary"># {reason}</div>}
        {changed && <QuestionChanged className="mt-2" />}
        <label className="mb-3 mt-2 flex items-center gap-2">
          <span className="shrink-0 font-mono text-[13px] text-main">{name} =</span>
          <InputGroup
            render={<span />}
            className="flex min-w-0 flex-1 items-center rounded-md border border-line-control bg-surface focus-within:border-line-focus"
          >
            <InputGroupInput
              type={revealed ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              aria-label={name}
              placeholder={t('Paste the value')}
              value={value}
              disabled={!canType || save.isPending}
              onChange={(event) => {
                onAnswering()
                setValue(event.target.value)
              }}
              className="px-2.5 py-1.5 font-mono text-[12.5px] text-main"
            />
            <button
              type="button"
              aria-pressed={revealed}
              aria-label={revealed ? t('Hide values') : t('Reveal values')}
              onClick={() => setRevealed((shown) => !shown)}
              className="px-2 text-tertiary hover:text-secondary"
            >
              {revealed ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </InputGroup>
        </label>
        {vaultOff && (
          <div
            role="status"
            className="-mt-1 mb-3 flex items-center gap-2 text-[12px] text-status-warning"
          >
            <span className="min-w-0 flex-1">
              {t('The Vault is not on for this computer yet. Turn it on, then save here.')}
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => requestSettingsSection('account.vault')}
            >
              {t('Turn on the Vault')}
            </Button>
          </div>
        )}
        {replaces && (
          <div role="status" className="-mt-1 mb-3 text-[12px] text-status-warning">
            {t(
              'A secret with this name already exists; saving replaces its value on all of its devices.',
            )}
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line-control/60 px-4 py-2.5">
        <span className="text-[11.5px] text-tertiary">
          {t('Never shown in the chat or to the AI.')}
        </span>
        <span className="flex gap-2">
          {ctx?.dismiss && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!interactive || save.isPending}
              onClick={() => {
                setCancelled('sending')
                void ctx.dismiss?.(card).then((ok) => setCancelled(ok ? 'yes' : 'no'))
              }}
            >
              {t('Cancel')}
            </Button>
          )}
          <Button type="submit" size="sm" disabled={!canType || !value || save.isPending}>
            {save.isPending ? t('Saving…') : saveLabel}
          </Button>
        </span>
      </div>
    </form>
  )
}
