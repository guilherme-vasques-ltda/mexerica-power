import { useRef, useState } from 'react'

import { makeAttachmentTurn } from '../../components/agent/panel/attachments'
import { toUiMessages } from '../../components/agent/panel/toUiMessages'
import { getAgentLocale } from '../../components/agent/panel/textUtils'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useStableCallback } from '../../hooks/useStableCallback'
import { useThisComputer } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { NOW, queryClient } from '../../lib/query/client'
import { runtimeInstancesQuery } from '../../lib/query/runtime'
import { nextTaskIntent, startNextTaskIn, useNextTaskIntent } from '../../lib/taskProjects'
import { ProjectError, request } from '../projects/client'

import { automaticWorkDestination, workDestinationKey } from './automatic-work'
import { CloudPlacementPicker } from './CloudPlacementPicker'
import { useCloudWorkStatus } from './cloud-work'

import type { CloudWorkOperation } from '../../../shared/mexerica/cloud-work'
import type { ComposerSend } from '../../components/agent/panel/composerMentionChips'
import type { PanelViewCtx } from '../../components/agent/panel/ctx'
import type { PlacementMode } from './CloudPlacementPicker'

type Send = Extract<CloudWorkOperation, { kind: 'cloudWorkSend' }>
type Attempt = { signature: string; body: Send; messageId: string }

/** Holds the choice and any admission receipt for this draft, without changing the manual Agent. */
export function useCloudPlacement(c: PanelViewCtx, draftKey: string, localSetup: boolean) {
  const { teamId, homeShown, newConversationCredentialAccess, openConversation, runtimeInstances } =
    c
  const user = useCurrentUser()
  const computer = useThisComputer()
  const intent = useNextTaskIntent(teamId)
  const key = JSON.stringify([teamId, user?.id, draftKey])
  const [chosen, choose] = useState<{ key: string; mode: PlacementMode }>()
  const mode = chosen?.key === key ? chosen.mode : 'agent'
  const managed = mode !== 'agent'
  const [sending, setSending] = useState(false)
  const [pendingKey, setPendingKey] = useState('')
  const inFlight = useRef(false)
  const prior = useRef<Attempt>(undefined)
  const status = useCloudWorkStatus(homeShown ? (teamId ?? '') : '', intent?.projectId)
  const quote = status.data
  const cloudCompatible =
    !intent?.workspace?.packageSource && (!intent?.path || Boolean(intent.projectId))
  const supported = quote?.canSend === true
  const availability = supported && !status.isError ? quote.availability : undefined
  const available = availability?.available === true && cloudCompatible
  const choice = {
    cloudCompatible,
    computer,
    userId: user?.id ?? '',
    preferredId: c.newConversationRuntime?.id,
  }
  const automatic =
    mode === 'automatic' && !localSetup
      ? automaticWorkDestination({
          ...choice,
          availability,
          agents: runtimeInstances,
        })
      : undefined
  const uncertain = pendingKey === key
  const predicted = mode === 'automatic' && uncertain ? { place: 'cloud' as const } : automatic
  const current = useStableCallback(
    (scope: string, place: PlacementMode) =>
      key === scope && homeShown && mode === place && !localSetup,
  )

  const submit: ComposerSend = async (text, files, mentions, options) => {
    if (!teamId || !user || !managed || inFlight.current) return false
    if (!navigator.onLine) {
      toast.error(t('Could not send the message'), t('You are offline'))

      return false
    }
    if (localSetup || options?.modelHint?.required) {
      toast.error(
        t('Could not send the message'),
        localSetup
          ? t('The selected local setup must run on its own computer.')
          : t('Required reviewers are unavailable here.'),
      )

      return false
    }
    const credentials = newConversationCredentialAccess
    const signature = JSON.stringify([
      key,
      intent?.projectId,
      intent?.groupId,
      intent?.workspace?.packageSource,
      text,
      files,
      mentions,
      options?.handoff,
      options?.modelHint,
      credentials,
    ])
    let attempt = prior.current?.signature === signature ? prior.current : undefined

    if (uncertain && !attempt) {
      toast.error(
        t('Could not send the message'),
        t('Retry the unchanged draft to confirm its earlier send.'),
      )

      return false
    }
    const stillSelected = () => current(key, mode) && nextTaskIntent(teamId) === intent

    inFlight.current = true
    setSending(true)
    try {
      if (mode === 'automatic' && !attempt) {
        const checked = await status.refetch()
        const checkedAgents =
          predicted?.place === 'computer'
            ? await queryClient.fetchQuery({ ...runtimeInstancesQuery(teamId), ...NOW })
            : runtimeInstances
        const known = new Set(runtimeInstances.map(({ id }) => id))
        const fresh = automaticWorkDestination({
          ...choice,
          availability:
            !checked.isError && checked.data?.canSend ? checked.data.availability : undefined,
          agents: checkedAgents.filter(({ id }) => known.has(id)),
        })

        if (!stillSelected()) return false
        if (!fresh || workDestinationKey(fresh) !== workDestinationKey(predicted)) {
          toast.error(
            t('Could not send the message'),
            t('Review the expected destination and send again.'),
          )

          return false
        }
        if (fresh.place === 'computer') {
          const accepted = await c.sendInActive(
            text,
            files,
            undefined,
            undefined,
            mentions,
            undefined,
            options?.handoff,
            undefined,
            undefined,
            undefined,
            options?.modelHint,
            fresh.runtime,
          )

          if (accepted && current(key, mode)) choose(undefined)

          return accepted
        }
      } else if (!available && !attempt) {
        toast.error(t('Could not send the message'), t('Mexerica Cloud is unavailable here.'))

        return false
      }

      if (!attempt) {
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

        if (!stillSelected()) return false
        attempt = { signature, body, messageId: parts.messageId }
        prior.current = attempt
      }
      if (!stillSelected()) return false
      setPendingKey(key)
      const receipt = (await request(teamId, attempt.body)) as {
        status?: unknown
        messageId?: unknown
      } | null

      if (receipt?.status !== 'accepted' || receipt.messageId !== attempt.messageId)
        throw new Error('Mexerica Cloud did not confirm this message')
      prior.current = undefined
      setPendingKey('')
      if (current(key, mode)) {
        if (stillSelected()) startNextTaskIn(teamId, null)
        choose(undefined)
        void openConversation(attempt.body.sessionId)
      }

      return true
    } catch (error) {
      const refused =
        error instanceof ProjectError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.code !== 'send_in_progress' &&
        error.code !== 'message_id_conflict'

      if (refused) {
        prior.current = undefined
        setPendingKey('')
      }
      toast.apiError(t('Could not send the message'), error, {
        fallback:
          refused && mode === 'automatic'
            ? t('Review the expected destination and send again.')
            : t('Could not send. Try again: it will not be sent twice.'),
      })
      void status.refetch()

      return false
    } finally {
      inFlight.current = false
      setSending(false)
    }
  }

  const picker = (supported || managed) && (
    <CloudPlacementPicker
      mode={mode}
      manualLabel={c.newConversationRuntime?.label ?? t('Agent')}
      available={available}
      cloudCompatible={cloudCompatible}
      localSetup={localSetup}
      predicted={predicted}
      sending={sending}
      uncertain={uncertain}
      project={
        intent?.projectId
          ? { name: intent.label ?? t('Project'), checked: supported && !status.isError }
          : undefined
      }
      onChange={(destination) => {
        if (uncertain) return
        if (destination === 'agent') choose(undefined)
        if (destination === 'automatic' && supported && !localSetup)
          choose({ key, mode: destination })
        if (destination === 'cloud' && available && !localSetup) choose({ key, mode: destination })
      }}
    />
  )

  return { managed, picker, submit }
}
