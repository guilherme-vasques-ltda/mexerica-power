import { vaultConfirmGate } from '../vault-confirm-live.ts'

import { cloudKeys } from './service.ts'

type Sender = { sender: { id: number } }

export function cloudKeysChannels(keys = cloudKeys({ confirm: vaultConfirmGate.require })) {
  return {
    'cloudKeys:give': (e: Sender, teamId: string, ask: unknown, byItself: boolean) =>
      keys.give(e.sender.id, teamId, ask, byItself),
    'cloudKeys:auto': (_e: unknown, projectId: string) => keys.auto(projectId),
    'cloudKeys:setAuto': (e: Sender, projectId: string, names: string[] | null) =>
      keys.setAuto(e.sender.id, projectId, names),
  }
}
