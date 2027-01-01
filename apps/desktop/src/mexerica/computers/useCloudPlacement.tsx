import { useRef, useState } from 'react'

import { makeAttachmentTurn } from '../../components/agent/panel/attachments'
import { toUiMessages } from '../../components/agent/panel/toUiMessages'
import { getAgentLocale } from '../../components/agent/panel/textUtils'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'
import { nextTaskIntent, startNextTaskIn } from '../../lib/taskProjects'
import { request } from '../projects/client'

import { useCloudWorkStatus } from './cloud-work'

import type { CloudWorkOperation } from '../../../shared/mexerica/cloud-work'
import type { ComposerSend } from '../../components/agent/panel/composerMentionChips'
import type { PanelViewCtx } from '../../components/agent/panel/ctx'

type Send = Extract<CloudWorkOperation, { kind: 'cloudWorkSend' }>

/** The cloud choice belongs to this draft. Waiting for a receipt keeps the draft until admission. */
export function useCloudPlacement(c: PanelViewCtx, draftKey: string, localSetup: boolean) {
  const { teamId, homeShown, newConversationCredentialAccess, openConversation } = c
  const user = useCurrentUser()
  const key = JSON.stringify([teamId, user?.id, draftKey])
  const [chosen, choose] = useState('')
  const cloud = chosen === key
  const [sending, setSending] = useState(false)
  const inFlight = useRef(false)
  const prior = useRef<{ signature: string; body: Send; messageId: string }>(undefined)
  const status = useCloudWorkStatus(homeShown ? (teamId ?? '') : '')
  const available =
    !status.isError && status.data?.canSend === true && status.data.availability.available
  const current = useStableCallback(
    (scope: string) => key === scope && homeShown && cloud && !localSetup,
  )
  const submit: ComposerSend = async (text, files, mentions, options) => {
    if (!teamId || !user || !cloud || inFlight.current) return false
    if (localSetup) {
      toast.error(
        t('Could not send the message'),
        t('The selected local setup must run on its own computer.'),
      )

      return false
    }
    if (options?.modelHint?.required) return false
    if (!available && !prior.current) {
      toast.error(t('Could not send the message'), t('Mexerica Cloud is unavailable here.'))

      return false
    }

    const intent = nextTaskIntent(teamId)
    const credentials = newConversationCredentialAccess
    const signature = JSON.stringify([
      key,
      intent?.projectId,
      intent?.groupId,
      text,
      files,
      mentions,
      options?.handoff,
      options?.modelHint,
      credentials,
    ])

    if (!available && prior.current?.signature !== signature) {
      toast.error(t('Could not send the message'), t('Mexerica Cloud is unavailable here.'))

      return false
    }

    inFlight.current = true
    setSending(true)
    try {
      let attempt = prior.current

      if (attempt?.signature !== signature) {
        const parts = makeAttachmentTurn(text, files, teamId, {
          currentUser: user,
          mentions,
          handoff: options?.handoff,
          modelHint: options?.modelHint,
        })
        const upload = files.length ? await parts.runUpload() : null
        const [message] = toUiMessages([parts.buildUserMsg(upload)])
        const body: Send = {
          kind: 'cloudWorkSend',
          sessionId: crypto.randomUUID(),
          expectedUserId: user.id,
          locale: getAgentLocale(),
          projectId: intent?.projectId,
          groupId: intent?.groupId,
          message,
          credentials,
        }

        attempt = { signature, body, messageId: parts.messageId }
        prior.current = attempt
      }
      if (!current(key) || nextTaskIntent(teamId) !== intent) return false
      const receipt = (await request(teamId, attempt.body)) as {
        status?: unknown
        messageId?: unknown
      } | null

      if (receipt?.status !== 'accepted' || receipt.messageId !== attempt.messageId)
        throw new Error('Mexerica Cloud did not confirm this message')
      prior.current = undefined
      if (current(key)) {
        choose('')
        if (nextTaskIntent(teamId) === intent) startNextTaskIn(teamId, null)
        void openConversation(attempt.body.sessionId)
      }

      return true
    } catch (error) {
      toast.apiError(t('Could not send the message'), error, {
        fallback: t('Could not send. Try again: it will not be sent twice.'),
      })
      void status.refetch()

      return false
    } finally {
      inFlight.current = false
      setSending(false)
    }
  }
  const picker = (available || cloud) && (
    <div className="flex flex-wrap items-center gap-2 px-3">
      <AppSelect
        ariaLabel={t('Destination')}
        size="sm"
        value={cloud ? 'cloud' : 'agent'}
        disabled={sending}
        onValueChange={(destination) => {
          if (destination === 'agent') choose('')
          if (destination === 'cloud' && available && !localSetup) choose(key)
        }}
        options={[
          { value: 'agent', label: c.newConversationRuntime?.label ?? t('Agent') },
          {
            value: 'cloud',
            label: 'Mexerica Cloud',
            description: localSetup
              ? t('The selected local setup must run on its own computer.')
              : undefined,
            disabled: (!available || localSetup) && !cloud,
          },
        ]}
      />
      {sending && (
        <span role="status" className="text-xs text-secondary">
          {t('Sending…')}
        </span>
      )}
      {cloud && (
        <span className="text-xs text-secondary">
          {t('Mexerica Cloud uses a separate working folder.')}
        </span>
      )}
    </div>
  )

  return { cloud, picker, submit }
}
