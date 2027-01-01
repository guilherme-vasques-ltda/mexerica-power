// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react'

import { api } from '../../../api'
import { useAccountLabelledInstances } from '../../../hooks/useAccountLabelledInstances'
import { useRuntimeInstances } from '../../../hooks/useRuntimeInstances'
import { t } from '../../../i18n/index.ts'
import { agentAvatarPick } from '../../../lib/agentAvatarChoices.ts'
import { useTopicRepick } from '../../../mexerica/bot-topics/useTopicRepick'
import { friendlyComputerName } from '../../../mexerica/computers/computer-name.ts'
import { detailsConfirm, showingDetails } from '../../../mexerica/conversation-move/detailsConfirm'
import { startMove } from '../../../mexerica/conversation-move/moveFlow'
import { moveKey, readMove, subscribeMoves } from '../../../mexerica/conversation-move/moveStore'
import { useCarriedFilesStatus } from '../../../mexerica/conversation-move/useCarriedFilesStatus'
import { chooseEngineModel } from '../../../mexerica/engine/chooseEngineModel'
import { shownEngineName } from '../../../mexerica/engine/builtInName.ts'
import { agentProvider } from '../../../types/runtime'
import { toast } from '../../ui/toast'

import type { TopicRepick } from '../../../mexerica/bot-topics/useTopicRepick'
import type { MoveRequest, MoveResult } from '../../../mexerica/conversation-move/moveStore'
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
      surface: 'composer',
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
  | 'runtimeState'
> &
  Partial<Pick<NonNullable<PanelViewCtx['activeTab']>, 'streaming'>>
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
  surface?: MoveRequest['surface']
}

/** The computer an agent runs on, as a move names it. */
function placeName(instance: RuntimeInstance): string {
  return instance.local ? friendlyComputerName(instance.local.deviceLabel) : instance.label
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
    surface = 'details',
  } = c
  const sessionId = tab?.sessionId
  const provider = tab?.agentRuntime
  const current = runtimeInstances.find((instance) => instance.id === tab?.runtimeId)
  // Only the Bot's engine picker can switch origins and retain the previous binding.
  const embedded =
    provider === ENGINE ||
    current?.provider === ENGINE ||
    Boolean(tab?.runtimeId?.includes('_mexerica-engine_'))
  const { start: startCarriedFiles } = useCarriedFilesStatus()
  const scope = moveKey(teamId ?? undefined, sessionId)
  const state = useSyncExternalStore(
    subscribeMoves,
    () => readMove(scope),
    () => readMove(scope),
  )
  const moving = Boolean(tab?.movingTo) || state?.step === 'waiting'

  useLayoutEffect(() => {
    if (surface === 'details') showingDetails(scope)
  }, [scope, surface])

  const runtimeControl = useMemo<RuntimeControl | undefined>(() => {
    if (!sessionId || !teamId || tab?.readOnly) return
    // A teammate's conversation: its agent's state and fixes, nothing to pick, as only its
    // owner can move it.
    // Mexerica (MEP-1539): a Bot's topic never moves; an untouched one changes its connection
    // on the topic itself.
    const canMove = !tab?.foreign && !embedded && !tab?.botTopicOf

    const onSelect: RuntimeControl['onSelect'] = async (runtimeId, access) => {
      const target = runtimeInstances.find((instance) => instance.id === runtimeId)
      const bot = Boolean(agentAvatarPick(sessionId))

      if (moving) return
      if (target?.provider === ENGINE) {
        if (current?.local?.modelOff)
          await chooseEngineModel({ teamId, sessionId, from: current.id, target })

        return
      }
      if (!target) {
        console.warn('[agent] conversation move skipped', { sessionId, teamId, runtimeId })
        toast.error(
          bot ? t('Could not move this Bot') : t('Could not move this task'),
          bot ? t('This Bot is not ready to move.') : t('This task is not ready to move.'),
        )

        return
      }
      const moved = async (result: MoveResult) => {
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
            targetName: placeName(
              runtimeInstances.find((instance) => instance.id === result.runtimeId) ?? target,
            ),
            move: result.files,
          })
      }

      await startMove({
        target: { instance: target, access, viewerId: c.currentUser?.id },
        teamId,
        sessionId,
        surface,
        bot,
        from: {
          runtimeId: tab?.runtimeId,
          name: current ? placeName(current) : (tab?.runtimeLabel ?? placeName(target)),
        },
        to: { runtimeId, name: placeName(target) },
        busy: tab?.runtimeState?.state === 'active' || Boolean(tab?.streaming),
        setMoving: (on) => setTab({ movingTo: on ? placeName(target) : undefined }),
        moved,
      })
    }
    const confirm = canMove ? detailsConfirm(scope, state) : undefined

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
          (current?.local?.modelOff &&
            Boolean(agentAvatarPick(sessionId)) &&
            instance.local?.deviceId === current.local.deviceId) ||
          instance.id === topicRepick?.nativeRuntimeId,
      ),
      ...(topicRepick && { onSelect: (runtimeId: string) => topicRepick.moveTo(runtimeId) }),
      ...(canMove && { movable: true, onSelect }),
      selectDisabled: moving,
      quotas: runtimeQuotas,
      unavailable:
        !runtimeInstancesLoading && !runtimeInstancesError && current?.status !== 'active',
      loading: runtimeInstancesLoading,
      error: runtimeInstancesError,
      onSettings: onOpenAgentSettings,
      ...(confirm && { confirm }),
    }
  }, [
    current,
    embedded,
    scope,
    state,
    surface,
    c.currentUser?.id,
    moving,
    provider,
    refreshHistory,
    sessionId,
    setTab,
    startCarriedFiles,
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
