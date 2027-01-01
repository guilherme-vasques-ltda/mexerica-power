// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMemo } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'
import { useThisComputer } from '../../../hooks/useThisComputer'
import { t } from '../../../i18n'
import { agentTier } from '../../../lib/agentName'
import { managesRuntime } from '../../../views/settings/agentPresentation'
import {
  editsRuntime,
  fallbackCandidates,
  offersFallbackSetup,
  saveFallbackThenMove,
} from '../../../views/settings/runtimeFallback'
import { useAgentDevices } from '../../../views/settings/useAgentDevices'
import { useRuntimeFallback } from '../../../views/settings/useRuntimeFallback'
import { toast } from '../../ui/toast'

import { FallbackSetupDialog } from './FallbackSetupDialog'
import { latestFailure, reinstallProvider } from './turnFailureActions'
import { useOpenIn } from './useOpenIn'

import type { PanelViewCtx } from './ctx'
import type { RuntimeControl } from './RuntimeSelector'

/**
 * The actions on a Task's failed turn. Switch runtime opens this panel's runtime list, whose
 * open state lives here so no other composer for the session opens too. When the runtime could
 * not run the turn and has no fallback, Set up fallback sets one for the team (the setting
 * runtime details shows) and moves the Task there.
 */
export function useTurnFailureActions(c: PanelViewCtx, control: RuntimeControl | undefined) {
  const agentMenu = useOpenIn(c.activeTab?.sessionId)
  const teamId = c.teamId ?? ''
  const failure = latestFailure(c.activeTab)
  const failed = Boolean(teamId && failure?.cause)
  const runtime = c.runtimeInstances.find((instance) => instance.id === c.activeTab?.runtimeId)
  const device = useAgentDevices(() => 0, teamId, {
    teamId,
    enabled: failed && Boolean(runtime?.local),
  }).list?.devices.find((entry) => entry.deviceId === runtime?.local?.deviceId)
  const { fallbacks, save } = useRuntimeFallback(teamId, runtime?.id, failed)
  const thisComputer = useThisComputer()
  const reinstall = reinstallProvider(failure?.cause, runtime, thisComputer)
  const onThisComputer = Boolean(runtime && agentTier(runtime, thisComputer) === 'local')
  const [open, setOpen] = useOpenIn(c.activeTab?.sessionId)
  const move = control?.onSelect
  const offered = offersFallbackSetup({
    cause: failure?.cause,
    runtime,
    edits: runtime ? editsRuntime(runtime, managesRuntime(runtime, device, c.isTeamAdmin)) : false,
    canMove: Boolean(move),
    fallbacks,
  })
  const openAgentMenu = useStableCallback(() => agentMenu[1](true))
  const openFallback = useStableCallback(() => setOpen(true))
  const closeFallback = useStableCallback(() => setOpen(false))
  const handleSaveFallback = useStableCallback((next: string) =>
    saveFallbackThenMove(
      () => save(next),
      () => {
        setOpen(false)
        if (runtime) toast.success(t('Fallback saved for {name}', { name: runtime.label }))
        void move?.(next)
      },
    ),
  )
  const dialogOpen = open && offered
  const hasMove = Boolean(move)
  const controlOptions = control?.options
  const candidates = useMemo(
    () => (runtime ? fallbackCandidates(controlOptions ?? [], runtime.id) : []),
    [controlOptions, runtime],
  )
  const fallbackDialog = useMemo(
    () =>
      control && runtime && hasMove ? (
        <FallbackSetupDialog
          open={dialogOpen}
          runtime={runtime}
          candidates={candidates}
          control={control}
          onClose={closeFallback}
          onManage={c.onOpenAgentSettings}
          onSave={handleSaveFallback}
        />
      ) : undefined,
    [
      candidates,
      closeFallback,
      control,
      c.onOpenAgentSettings,
      dialogOpen,
      handleSaveFallback,
      hasMove,
      runtime,
    ],
  )
  const sessionId = c.activeTab?.sessionId
  const readOnly = c.activeTab?.readOnly
  const foreign = c.activeTab?.foreign
  const failureId = failure?.id
  const canSwitch = Boolean(failureId && sessionId && !readOnly && !foreign)
  const setUpFallback = offered ? openFallback : undefined
  const turnSwitch = useMemo(
    () =>
      canSwitch && failureId
        ? {
            partId: failureId,
            switchAgent: openAgentMenu,
            setUpFallback,
            fallbackDialog,
            reinstall,
            onThisComputer,
          }
        : null,
    [canSwitch, failureId, openAgentMenu, setUpFallback, fallbackDialog, reinstall, onThisComputer],
  )

  return { agentMenu, turnSwitch }
}
