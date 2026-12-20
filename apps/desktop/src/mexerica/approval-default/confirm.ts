// MEP-1411: the first turn creates the conversation in its mode. A composer's state may be older
// than the saved pick or than the server, so the mode is checked again right before it is sent.
import { PERMISSION_MODE_KEY } from '../../lib/permissionMode.ts'

import { noticeRecorded } from './mode.ts'

import type { WindowAgentApi } from '../../api/window-agent'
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

/**
 * For a conversation about to start in automatic approval: a pick saved anywhere wins over the
 * composer's state; with nothing saved, the server is asked again, and any doubt asks first.
 */
export async function confirmAutomaticApproval(
  storage: ModeStorage,
  revalidate: () => Promise<boolean>,
): Promise<PermissionMode> {
  let saved: string | null

  try {
    saved = storage.getItem(PERMISSION_MODE_KEY)
  } catch {
    return 'auto'
  }
  if (saved !== null) return saved === 'bypass' ? 'bypass' : 'auto'
  if (!noticeRecorded(storage)) return 'auto'

  return (await revalidate().catch(() => false)) ? 'bypass' : 'auto'
}

/** `agentStart` with the mode confirmed; `askFirst` runs when the conversation starts asking. */
export function confirmedModeApi(api: Pick<WindowAgentApi, 'agentStart'>, askFirst: () => void) {
  return {
    agentStart(request: StartRequest) {
      const send = (permissionMode: PermissionMode | undefined) => {
        if (request.permissionMode === 'bypass' && permissionMode !== 'bypass') askFirst()

        return api.agentStart({ ...request, permissionMode })
      }

      return request.permissionMode === 'bypass'
        ? confirmAutomaticApproval(localStorage, revalidateCatastropheGuard).then(send)
        : send(request.permissionMode)
    },
  }
}
