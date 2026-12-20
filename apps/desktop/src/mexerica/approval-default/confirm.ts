// MEP-1411: the first turn creates the conversation in its mode. A composer's state may be older
// than the saved pick or than the server, so the mode is checked again right before it is sent.
import { PERMISSION_MODE_KEY } from '../../lib/permissionMode.ts'

import { noticeRecorded } from './mode.ts'

import type { WindowAgentApi } from '../../api/window-agent'
import type { PanelCtx } from '../../components/agent/panel/ctx'
import type { Tab } from '../../components/agent/panel/model'
import type { PermissionMode } from '../../lib/permissionMode.ts'

type StartRequest = Parameters<WindowAgentApi['agentStart']>[0]
type ModeStorage = Pick<Storage, 'getItem' | 'setItem'>

const revalidated = new Set<(guarded: boolean) => void>()

export function onCatastropheGuardRevalidated(listener: (guarded: boolean) => void): () => void {
  revalidated.add(listener)

  return () => {
    revalidated.delete(listener)
  }
}

/** Asks the server again; no answer counts as no check. */
export async function revalidateCatastropheGuard(): Promise<boolean> {
  const guarded = await window.api.mexericaCatastropheGuard().catch(() => false)

  for (const listener of revalidated) listener(guarded)

  return guarded
}

/** The saved pick; one that cannot be read asks first. */
function savedMode(storage: ModeStorage): PermissionMode | null {
  let saved: string | null

  try {
    saved = storage.getItem(PERMISSION_MODE_KEY)
  } catch {
    return 'auto'
  }
  if (saved === null) return null

  return saved === 'bypass' ? 'bypass' : 'auto'
}

/**
 * For a conversation about to start in automatic approval: a pick saved anywhere wins over the
 * composer's state, including one made while the server is asked; with nothing saved, the server
 * is asked again, and any doubt asks first.
 */
export async function confirmAutomaticApproval(
  storage: ModeStorage,
  revalidate: () => Promise<boolean>,
): Promise<PermissionMode> {
  const saved = savedMode(storage)

  if (saved !== null) return saved
  if (!noticeRecorded(storage)) return 'auto'
  const guarded = await revalidate().catch(() => false)

  return savedMode(storage) ?? (guarded ? 'bypass' : 'auto')
}

const confirming = new Map<string, boolean>()

/** Stop asked for a first turn whose mode is still being confirmed; no server answer undoes it. */
export function stopConfirmingTurn(streamId: string | null): void {
  if (streamId !== null && confirming.has(streamId)) confirming.set(streamId, true)
}

/**
 * `agentStart` with the mode confirmed; `askFirst` runs when the conversation starts asking. A
 * turn stopped while the mode was being confirmed is not sent and ends here.
 */
export function confirmedModeApi(
  api: Pick<WindowAgentApi, 'agentStart'>,
  askFirst: () => void,
  { tabsRef, setTabs }: Pick<PanelCtx, 'setTabs' | 'tabsRef'>,
) {
  return {
    agentStart(request: StartRequest) {
      if (request.permissionMode !== 'bypass') return api.agentStart(request)
      const ours = (tab: Tab) => tab.streamId === request.streamId

      confirming.set(request.streamId, false)

      return confirmAutomaticApproval(localStorage, revalidateCatastropheGuard).then(
        (permissionMode) => {
          const stopAsked = confirming.get(request.streamId) === true

          confirming.delete(request.streamId)
          if (stopAsked || tabsRef.current.some((tab) => ours(tab) && tab.phase === 'stopping')) {
            setTabs((prev) =>
              prev.map((tab) =>
                ours(tab)
                  ? { ...tab, streaming: false, streamId: null, streamStartedAt: null, phase: null }
                  : tab,
              ),
            )

            return
          }
          if (permissionMode !== 'bypass') askFirst()

          return api.agentStart({ ...request, permissionMode })
        },
      )
    },
  }
}
