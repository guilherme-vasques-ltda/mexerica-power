/* eslint-disable max-lines -- the carried files consent and notices (MEP-1353) add their lines. */
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { FolderInput } from 'lucide-react'
import { createElement, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { api } from '../../../api'
import { decideErrorToast } from '../../../api/errors'
import { useAccountLabelledInstances } from '../../../hooks/useAccountLabelledInstances'
import { useRuntimeInstances } from '../../../hooks/useRuntimeInstances'
import { t } from '../../../i18n/index.ts'
import { agentAvatarPick } from '../../../lib/agentAvatarChoices.ts'
import { localAgentMoveWarning, moveNotice } from '../../../lib/localAgentSharing'
import {
  destinationNotice,
  destinationRefusal,
} from '../../../mexerica/conversation-move/destination'
import { useTopicRepick } from '../../../mexerica/bot-topics/useTopicRepick'
import { carryFilesPlan, fileMoveFailure } from '../../../mexerica/conversation-move/files'
import { DestinationServicesList } from '../../../mexerica/conversation-move/DestinationServicesList'
import { answeredInTime, servicesNeedReview } from '../../../mexerica/conversation-move/services'
import { readCarryFilesSetting } from '../../../mexerica/conversation-move/preference'
import { useCarriedFilesStatus } from '../../../mexerica/conversation-move/useCarriedFilesStatus'
import { shownEngineName } from '../../../mexerica/engine/builtInName.ts'
import { agentProvider } from '../../../types/runtime'
import { toast } from '../../ui/toast'

import type { MoveDestinationCheck } from '../../../mexerica/conversation-move/destination'
import type { DestinationServices } from '../../../mexerica/conversation-move/services'
import type { TopicRepick } from '../../../mexerica/bot-topics/useTopicRepick'
import type { RuntimeInstance } from '../../../types/runtime'
import type { PanelViewCtx } from './ctx'
import type { RuntimeControl } from './RuntimeSelector'

const ENGINE = 'mexerica-engine'

/** The runtime chip in an open conversation's composer: names the agent the
 *  conversation runs on, and lists the others — picking one moves it there. */
export function useConversationRuntimeControl(c: PanelViewCtx): {
  runtimeControl: RuntimeControl | undefined
  /** Mexerica (MEP-1539): set while a Bot's topic has not started and may change its model. */
  topicRepick: TopicRepick | undefined
} {
  const catalog = useRuntimeInstances(c.activeTab ? c.teamId : undefined)
  const instances = useAccountLabelledInstances(catalog.instances)

  const update = (patch: Partial<RuntimeTab>) =>
    c.setTabs((previous) =>
      previous.map((entry) => (entry.id === c.activeTab?.id ? { ...entry, ...patch } : entry)),
    )
  const topicRepick = useTopicRepick(c.teamId, c.activeTab, update)

  return {
    topicRepick,
    runtimeControl: useSessionRuntimeControl({
      ...c,
      runtimeInstances: instances,
      runtimeInstancesLoading: catalog.loading,
      runtimeInstancesError: catalog.error,
      update,
      topicRepick,
    }),
  }
}

type RuntimeTab = Pick<
  NonNullable<PanelViewCtx['activeTab']>,
  | 'id'
  | 'sessionId'
  | 'agentRuntime'
  | 'runtimeId'
  | 'runtimeLabel'
  | 'movingTo'
  | 'readOnly'
  | 'foreign'
  | 'timelineEvents'
  | 'botTopicOf'
>
type SessionRuntimeContext = Pick<
  PanelViewCtx,
  | 'teamId'
  | 'isTeamAdmin'
  | 'runtimeInstances'
  | 'runtimeInstancesLoading'
  | 'runtimeInstancesError'
  | 'runtimeQuotas'
  | 'onOpenAgentSettings'
  | 'currentUser'
  | 'refreshHistory'
> & {
  activeTab: RuntimeTab | null
  update: (patch: Partial<RuntimeTab>) => void
  topicRepick?: TopicRepick
}

function confirmMoveLabel(carryFiles: boolean, withoutFiles: boolean): string {
  if (carryFiles) return t('Move with files')
  if (withoutFiles) return t('Move without files')

  return t('Move')
}

/** Shared move flow for a Task and its Bot chat, including host-trust confirmation. */
export function useSessionRuntimeControl(c: SessionRuntimeContext): RuntimeControl | undefined {
  const {
    activeTab: tab,
    teamId,
    isTeamAdmin,
    runtimeInstances,
    runtimeInstancesLoading,
    runtimeInstancesError,
    runtimeQuotas,
    onOpenAgentSettings,
    refreshHistory,
    update: setTab,
    topicRepick,
  } = c
  const sessionId = tab?.sessionId
  const tabId = tab?.id
  const provider = tab?.agentRuntime
  const current = runtimeInstances.find((instance) => instance.id === tab?.runtimeId)
  // Only the Bot's engine picker can switch origins and retain the previous binding.
  const embedded =
    provider === ENGINE ||
    current?.provider === ENGINE ||
    Boolean(tab?.runtimeId?.includes('_mexerica-engine_'))
  const moving = Boolean(tab?.movingTo)
  const moveInFlight = useRef(false)
  const checkInFlight = useRef(false)
  const runtimeLabel = tab?.runtimeLabel
  const { start: startCarriedFiles } = useCarriedFilesStatus()

  const move = useCallback(
    async (runtimeId: string, grantComputerUse?: boolean, carryFiles?: boolean) => {
      const target = runtimeInstances.find((instance) => instance.id === runtimeId)
      const bot = Boolean(sessionId && agentAvatarPick(sessionId))

      if (embedded || target?.provider === ENGINE || moving || moveInFlight.current) return
      if (!sessionId || !tabId || !teamId || !target) {
        console.warn('[agent] conversation move skipped', {
          sessionId,
          tabId,
          teamId,
          runtimeId,
          found: Boolean(target),
        })
        toast.error(
          bot ? t('Could not move this Bot') : t('Could not move this task'),
          bot ? t('This Bot is not ready to move.') : t('This task is not ready to move.'),
        )

        return
      }
      // The timeline shows a pending line from here until the move's own event
      // replaces it, so the result needs no toast of its own.
      moveInFlight.current = true
      setTab({ movingTo: target.label })
      try {
        const result = await api.agentMoveConversationRuntime(
          sessionId,
          teamId,
          runtimeId,
          grantComputerUse,
          carryFiles === true ? true : undefined,
        )

        // Read the event back now rather than on the next catch-up poll.
        const detail = await api
          .agentGetConversation(sessionId, teamId, { tail: 1 })
          .catch(() => null)

        setTab({
          runtimeId: result.runtimeId,
          runtimeLabel: result.runtimeLabel,
          agentRuntime: result.agentRuntime,
          ...(detail ? { timelineEvents: detail.timelineEvents } : {}),
          movingTo: undefined,
        })
        window.dispatchEvent(new Event('nuphos:conversation-runtime-moved'))
        void refreshHistory()
        if (result.files)
          startCarriedFiles({
            sessionId,
            teamId,
            targetName: target.label,
            move: result.files,
          })
      } catch (cause) {
        setTab({ movingTo: undefined })
        console.warn('[agent] conversation move failed', cause)
        const stayedOn =
          current?.local?.deviceLabel ?? current?.label ?? runtimeLabel ?? target.label
        const filesFailure = fileMoveFailure(cause, { label: stayedOn }, target)

        if (filesFailure) {
          toast.error(
            bot ? t('Could not move this Bot') : t('Could not move this task'),
            filesFailure,
          )
        } else if (decideErrorToast(cause).action === 'show') {
          toast.apiError(bot ? t('Could not move this Bot') : t('Could not move this task'), cause)
        } else {
          toast.error(
            bot ? t('Could not move this Bot') : t('Could not move this task'),
            t('The runtime did not accept the move. Check your connection and try again.'),
          )
        }
      } finally {
        moveInFlight.current = false
      }
    },
    [
      current,
      embedded,
      moving,
      refreshHistory,
      runtimeInstances,
      runtimeLabel,
      sessionId,
      setTab,
      startCarriedFiles,
      tabId,
      teamId,
    ],
  )

  // Explain host trust, and who would lose reply, before a move.
  const [pendingMove, setPendingMove] = useState<{
    target: RuntimeInstance
    notice: string
    docs: boolean
    grant: boolean
    carryFiles: boolean
    withoutFiles: boolean
    /** Where the answer was read: another conversation or team never confirms with it. */
    scope: string
    services?: DestinationServices
    changed?: boolean
  } | null>(null)
  const scope = `${teamId ?? ''}:${sessionId ?? ''}`
  const keepOpen = useRef(false)
  const latestScope = useRef(scope)

  useLayoutEffect(() => {
    latestScope.current = scope
  }, [scope])

  const runtimeControl = useMemo<RuntimeControl | undefined>(() => {
    if (!sessionId || !teamId || tab?.readOnly) return
    // A teammate's conversation: its agent's state and fixes, nothing to pick, as only its
    // owner can move it.
    // Mexerica (MEP-1539): a Bot's topic never moves; an untouched one changes its connection
    // on the topic itself.
    const canMove = !tab?.foreign && !embedded && !tab?.botTopicOf

    return {
      teamId,
      sessionId,
      canUpdateTeamAgents: isTeamAdmin,
      // Nothing to show until the conversation says which agent it is on.
      value: provider
        ? {
            id: tab?.runtimeId,
            provider,
            label: shownEngineName(
              current?.label ?? tab?.runtimeLabel ?? agentProvider(provider).label,
            ),
            status: current?.status,
          }
        : null,
      options: runtimeInstances.filter(
        (instance) =>
          instance.provider !== ENGINE ||
          instance === current ||
          instance.id === topicRepick?.nativeRuntimeId,
      ),
      ...(topicRepick && { onSelect: (runtimeId: string) => topicRepick.moveTo(runtimeId) }),
      ...(canMove && {
        movable: true,
        onSelect: async (runtimeId: string, access) => {
          const target = runtimeInstances.find((instance) => instance.id === runtimeId)

          if (
            target?.provider === ENGINE ||
            checkInFlight.current ||
            moving ||
            moveInFlight.current
          )
            return
          if (!target) {
            await move(runtimeId)

            return
          }
          const hostTrust = localAgentMoveWarning(target, access, c.currentUser?.id)

          checkInFlight.current = true
          try {
            const check = await api
              .agentCheckConversationMove(sessionId, teamId, runtimeId)
              // A backend without the check: nobody to list, as before.
              .catch(() => null)
            // Mexerica (MEP-1018): the destination's RAM limit and the project folder.
            const refusal = destinationRefusal(target, check)

            if (refusal) {
              toast.error(t('Could not move this task'), refusal)

              return
            }
            const filesPlan = carryFilesPlan(
              check ? { ...check, label: target.label } : null,
              readCarryFilesSetting(),
            )
            const notice =
              [
                moveNotice(target, hostTrust, check),
                destinationNotice(target, check),
                filesPlan.notice,
              ]
                .filter(Boolean)
                .join(' ') || undefined

            const services = (check as MoveDestinationCheck | null)?.services

            if (!notice && !filesPlan.carry && !servicesNeedReview(services)) {
              await move(runtimeId)

              return
            }
            setPendingMove({
              target,
              notice: notice ?? '',
              docs: hostTrust !== undefined,
              grant: Boolean(check?.canGrant && check.losing.length > 0),
              carryFiles: filesPlan.carry,
              withoutFiles: filesPlan.withoutFiles,
              scope,
              ...(services ? { services } : {}),
            })
          } finally {
            checkInFlight.current = false
          }
        },
      }),
      selectDisabled: moving,
      quotas: runtimeQuotas,
      unavailable:
        !runtimeInstancesLoading && !runtimeInstancesError && current?.status !== 'active',
      loading: runtimeInstancesLoading,
      error: runtimeInstancesError,
      onSettings: onOpenAgentSettings,
      ...(canMove && pendingMove?.scope === scope
        ? {
            confirm: {
              title: t('Move to {name}?', { name: pendingMove.target.label }),
              description: pendingMove.notice,
              ...(pendingMove.services
                ? {
                    details: createElement(DestinationServicesList, {
                      target: pendingMove.target.label,
                      services: pendingMove.services,
                      changed: pendingMove.changed,
                    }),
                  }
                : {}),
              sharedComputerDocs: pendingMove.docs,
              confirmLabel: confirmMoveLabel(pendingMove.carryFiles, pendingMove.withoutFiles),
              ...(pendingMove.carryFiles
                ? { icon: createElement(FolderInput, { className: 'h-4 w-4', strokeWidth: 2 }) }
                : {}),
              onConfirm: async () => {
                // Mexerica (MEP-2644): the list the person read must still hold on the server.
                if (pendingMove.services) {
                  let latest: MoveDestinationCheck

                  try {
                    latest = await answeredInTime(
                      api.agentCheckConversationMove(sessionId, teamId, pendingMove.target.id),
                    )
                  } catch (cause) {
                    if (latestScope.current !== pendingMove.scope) return
                    keepOpen.current = true
                    toast.apiError(t('Could not move this task'), cause, {
                      fallback: t('Check your connection and try again.'),
                    })

                    return
                  }
                  // The person went to another conversation meanwhile: nothing moves behind them.
                  if (latestScope.current !== pendingMove.scope) return
                  const refusal = destinationRefusal(pendingMove.target, latest)

                  if (refusal) {
                    setPendingMove(null)
                    toast.error(t('Could not move this task'), refusal)

                    return
                  }
                  if (
                    latest.services &&
                    latest.services.revision !== pendingMove.services.revision
                  ) {
                    keepOpen.current = true
                    setPendingMove({ ...pendingMove, services: latest.services, changed: true })

                    return
                  }
                }
                setPendingMove(null)
                void move(pendingMove.target.id, pendingMove.grant, pendingMove.carryFiles)
              },
              onCancel: () => {
                // The dialog also closes itself after a confirmation, which a changed list outlives.
                if (keepOpen.current) keepOpen.current = false
                else setPendingMove(null)
              },
            },
          }
        : {}),
    }
  }, [
    current,
    embedded,
    pendingMove,
    scope,
    c.currentUser?.id,
    move,
    moving,
    provider,
    sessionId,
    tab,
    teamId,
    isTeamAdmin,
    runtimeInstances,
    runtimeInstancesLoading,
    runtimeInstancesError,
    runtimeQuotas,
    onOpenAgentSettings,
    topicRepick,
  ])

  return runtimeControl
}
